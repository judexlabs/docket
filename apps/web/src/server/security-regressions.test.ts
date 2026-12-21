// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../lib/auth.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import { handleAiEvaluateRequest } from './ai/http-handler.ts';
import type { DocketEnv } from './env.ts';
import { handleRpcRequest } from './orpc/handler.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

function createBaseEnv(d1: DocketEnv['DB']) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-orpc-security-0123456789abcdef01234567',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
  } satisfies DocketEnv;
}

const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startServer(env: DocketEnv) {
  let serverUrl = '';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') {
        headers.set(key, value);
      } else if (Array.isArray(value)) {
        headers.set(key, value.join(', '));
      }
    }

    const request = new Request(`${serverUrl}${req.url ?? '/'}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });

    const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

    const response = request.url.includes('/api/ai/evaluate')
      ? await handleAiEvaluateRequest(request, runtimeEnv)
      : await handleRpcRequest(request, runtimeEnv);

    res.statusCode = response.status;

    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  activeServers.push(server);

  return serverUrl;
}

async function createActor(
  env: DocketEnv,
  serverUrl: string,
  email: string,
  role: 'user' | 'mod' | 'admin',
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
) {
  const auth = createAuth({ ...env, BETTER_AUTH_URL: serverUrl });

  const signUp = await auth.handler(
    new Request(`${serverUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'strong-password-12345',
        name: email.split('@')[0] ?? 'Actor',
      }),
    }),
  );

  const cookie = (signUp.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  const payload = (await signUp.json()) as { user: { id: string } };

  if (role !== 'user') {
    sqlite.prepare('UPDATE user SET role = ? WHERE id = ?').run(role, payload.user.id);
  }

  const key = await auth.api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: payload.user.id,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: payload.user.id, cookie, apiKey: key.key };
}

describe('oRPC and AI security regressions', () => {
  it('blocks non-mod/admin writes on hidden cases across all 6 case-scoped mutations', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const author = await createActor(env, serverUrl, 'hidden-author@example.org', 'user', sqlite);

    const mod = await createActor(env, serverUrl, 'hidden-mod@example.org', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Hidden Mutation Guard Case',
      oneLiner: 'Ensure hidden cases reject non-moderator mutations.',
      targetPersona: 'Security reviewers',
      category: 'security',
    });

    const exhibit = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'FIELD_DATA',
      sourceUrl: 'https://example.com/initial-exhibit',
      excerptText: 'Initial exhibit created before hiding the case.',
    });

    await modClient.cases.hide({ caseId: created.id, reason: 'Under review' });

    await expect(authorClient.cases.vote({ caseId: created.id, value: 1 })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await expect(
      authorClient.exhibits.add({
        caseId: created.id,
        signalType: 'FIELD_DATA',
        sourceUrl: 'https://example.com/hidden-exhibit',
        excerptText: 'Should not be persisted on a hidden case.',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      authorClient.challenges.add({
        caseId: created.id,
        basis: 'EVIDENCE',
        riskCode: 'HIDDEN_RISK',
        severity: 'HIGH',
        rationale: 'Should not be persisted on a hidden case.',
        linkedExhibitIds: [exhibit.id],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      authorClient.comments.add({
        caseId: created.id,
        bodyJson: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Blocked reply.' }] }],
        },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      authorClient.evaluations.trigger({
        caseId: created.id,
        panelRole: 'INTAKE_TRIAGE',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    await expect(
      authorClient.precedents.add({
        caseId: created.id,
        name: 'Blocked Precedent',
        repoUrl: 'https://github.com/example/blocked',
        outcome: 'SHIPPED_ACTIVE',
        summary: 'Should not be persisted on a hidden case.',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    for (const [table, expectedCount] of [
      ['case_votes', 0],
      ['exhibits', 1],
      ['challenges', 0],
      ['comments', 0],
      ['evaluations', 0],
      ['precedents', 0],
    ] as const) {
      const row = sqlite
        .prepare(`SELECT count(*) AS count FROM ${table} WHERE case_id = ?`)
        .get(created.id) as { count: number };

      expect(row.count).toBe(expectedCount);
    }

    const modVote = await modClient.cases.vote({ caseId: created.id, value: 1 });

    expect(modVote.voteScore).toBe(1);
  });

  it('transitions cases to PRECEDENT only for mod/admin precedent submissions', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const author = await createActor(env, serverUrl, 'prec-author@example.org', 'user', sqlite);

    const mod = await createActor(env, serverUrl, 'prec-mod@example.org', 'mod', sqlite);

    const admin = await createActor(env, serverUrl, 'prec-admin@example.org', 'admin', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const adminClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${admin.apiKey}` },
    });

    const modCase = await authorClient.cases.create({
      title: 'Precedent Lock Guard Case One',
      oneLiner: 'Regular users cannot lock a case into PRECEDENT.',
      targetPersona: 'Product teams',
      category: 'infra',
    });

    const userPrecedent = await authorClient.precedents.add({
      caseId: modCase.id,
      name: 'User Submitted Precedent',
      repoUrl: 'https://github.com/example/user-precedent',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Recorded without triggering the irreversible PRECEDENT lock.',
    });

    expect(userPrecedent.outcome).toBe('SHIPPED_ACTIVE');

    const afterUser = await authorClient.cases.getBySlug({ slug: modCase.slug });

    expect(afterUser.lifecycleState).toBe('FILED');
    expect(afterUser.precedents).toHaveLength(1);

    await modClient.precedents.add({
      caseId: modCase.id,
      name: 'Moderator Verified Precedent',
      repoUrl: 'https://github.com/example/mod-precedent',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Confirmed shipped precedent transitions case state.',
    });

    const afterMod = await modClient.cases.getBySlug({ slug: modCase.slug });

    expect(afterMod.lifecycleState).toBe('PRECEDENT');

    const adminCase = await authorClient.cases.create({
      title: 'Precedent Lock Guard Case Two',
      oneLiner: 'Admins can trigger the PRECEDENT transition.',
      targetPersona: 'Product teams',
      category: 'infra',
    });

    await adminClient.precedents.add({
      caseId: adminCase.id,
      name: 'Admin Verified Precedent',
      repoUrl: 'https://github.com/example/admin-precedent',
      outcome: 'SHUTDOWN_CONFIRMED_KILL',
      summary: 'Confirmed shutdown precedent transitions case state.',
    });

    const afterAdmin = await adminClient.cases.getBySlug({ slug: adminCase.slug });

    expect(afterAdmin.lifecycleState).toBe('PRECEDENT');
  });

  it('returns 403 for banned users across RPC and AI endpoints and prevents public caching on credentialed reads', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const banned = await createActor(env, serverUrl, 'banned@example.org', 'user', sqlite);

    sqlite.prepare('UPDATE user SET banned = 1 WHERE id = ?').run(banned.userId);

    const rpcCreateRes = await fetch(`${serverUrl}/api/rpc/cases/create`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${banned.apiKey}`,
      },
      body: JSON.stringify({
        json: {
          title: 'Banned User Attempt',
          oneLiner: 'Must be rejected with 403.',
          targetPersona: 'Reviewers',
          category: 'security',
        },
      }),
    });

    expect(rpcCreateRes.status).toBe(403);

    const rpcKeysRes = await fetch(`${serverUrl}/api/rpc/apiKeys/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: banned.cookie,
        origin: serverUrl,
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(rpcKeysRes.status).toBe(403);

    const aiRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${banned.apiKey}`,
      },
      body: JSON.stringify({
        mode: 'copilot',
        draft: {
          title: 'Banned AI Attempt',
          oneLiner: 'Must be rejected with 403 before quota consumption.',
        },
      }),
    });

    expect(aiRes.status).toBe(403);

    expect(await aiRes.json()).toEqual({ message: 'Account is banned.' });

    const bannedListRes = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${banned.apiKey}`,
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(bannedListRes.status).toBe(200);
    expect(bannedListRes.headers.get('cache-control')).toBe('private, no-store');

    const badBearerListRes = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer dk_bad',
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(badBearerListRes.status).toBe(200);
    expect(badBearerListRes.headers.get('cache-control')).toBe('private, no-store');

    const anonListRes = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: {} }),
    });

    expect(anonListRes.status).toBe(200);

    expect(anonListRes.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=120',
    );
  });
});
