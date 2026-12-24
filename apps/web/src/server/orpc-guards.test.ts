// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../lib/auth.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import type { DocketEnv } from './env.ts';
import { handleRpcRequest } from './orpc/handler.ts';
import { createTestUserSession } from './test-auth-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

function createBaseEnv(d1: DocketEnv['DB']) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-orpc-guards-0123456789abcdef0123456789',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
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

    const response = await handleRpcRequest(
      new Request(`${serverUrl}${req.url ?? '/'}`, {
        method: req.method,
        headers,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      }),
      { ...env, BETTER_AUTH_URL: serverUrl },
    );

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
  role: 'user' | 'mod',
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(
    runtimeEnv,
    {
      email,
      name: email.split('@')[0] ?? 'Actor',
      ...(role === 'mod' ? { role: 'mod' } : {}),
    },
    sqlite,
  );

  const auth = createAuth(runtimeEnv);

  const key = await auth.api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, apiKey: key.key };
}

describe('oRPC visibility, caching, write-free auth, and conflict guards', () => {
  it('returns 404 on child listByCase endpoints for soft-deleted and hidden cases', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const author = await createActor(env, serverUrl, 'vis-author@example.org', 'user', sqlite);

    const mod = await createActor(env, serverUrl, 'vis-mod@example.org', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const anonClient = createDocketRpcClient({ baseUrl: serverUrl });

    const created = await authorClient.cases.create({
      title: 'Visibility Guard Validation Case',
      oneLiner: 'Ensure child endpoints match parent case visibility.',
      targetPersona: 'Reviewers',
      category: 'security',
    });

    await modClient.cases.hide({ caseId: created.id, reason: 'Moderation hold' });

    await expect(anonClient.exhibits.listByCase({ caseId: created.id })).rejects.toThrow(
      /not found/i,
    );

    await expect(anonClient.comments.listByCase({ caseId: created.id })).rejects.toThrow(
      /not found/i,
    );

    await expect(anonClient.precedents.listByCase({ caseId: created.id })).rejects.toThrow(
      /not found/i,
    );

    await expect(anonClient.evaluations.listByCase({ caseId: created.id })).rejects.toThrow(
      /not found/i,
    );

    expect(await modClient.exhibits.listByCase({ caseId: created.id })).toEqual([]);

    sqlite
      .prepare('UPDATE cases SET hidden_at = NULL, deleted_at = ? WHERE id = ?')
      .run(Date.now(), created.id);

    await expect(modClient.exhibits.listByCase({ caseId: created.id })).rejects.toThrow(
      /not found/i,
    );
  });

  it('does not emit public Cache-Control when anonymous read throws NOT_FOUND', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const missingResponse = await fetch(`${serverUrl}/api/rpc/cases/getBySlug`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { slug: 'does-not-exist-anywhere' } }),
    });

    expect(missingResponse.status).toBe(404);

    const cacheControl = missingResponse.headers.get('cache-control') ?? '';

    expect(cacheControl).not.toMatch(/public/i);
  });

  it('performs zero cases UPDATE writes on rejected setLifecycleState and returns CONFLICT on stale challenge resolve', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const author = await createActor(env, serverUrl, 'toctou-author@example.org', 'user', sqlite);

    const challenger = await createActor(
      env,
      serverUrl,
      'toctou-challenger@example.org',
      'user',
      sqlite,
    );

    const mod = await createActor(env, serverUrl, 'toctou-mod@example.org', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const challengerClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${challenger.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Optimistic Guard Validation Case',
      oneLiner: 'Ensure failed transitions never mutate cases.updated_at.',
      targetPersona: 'Backend engineers',
      category: 'infra',
    });

    const sentinelUpdatedAt = 1_700_000_000_000;

    sqlite
      .prepare('UPDATE cases SET updated_at = ? WHERE id = ?')
      .run(sentinelUpdatedAt, created.id);

    await expect(
      authorClient.cases.setLifecycleState({ caseId: created.id, targetState: 'VIABLE' }),
    ).rejects.toThrow(/automated evaluation|system/i);

    const rowAfterReject = sqlite
      .prepare('SELECT updated_at FROM cases WHERE id = ?')
      .get(created.id) as { updated_at: number };

    expect(rowAfterReject.updated_at).toBe(sentinelUpdatedAt);

    const exhibit = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'FIELD_DATA',
      sourceUrl: 'https://example.com/field-note',
      excerptText: 'Documented production bottleneck reproduced across teams.',
    });

    const challenge = await challengerClient.challenges.add({
      caseId: created.id,
      basis: 'EVIDENCE',
      riskCode: 'FATAL_COST',
      severity: 'CRITICAL',
      rationale: 'Unit economics stay negative at every plausible price point.',
      linkedExhibitIds: [exhibit.id],
    });

    const fatal = await modClient.challenges.confirmFatal({ challengeId: challenge.id });

    expect(fatal.status).toBe('CONFIRMED_FATAL');

    const conflictResponse = await fetch(`${serverUrl}/api/rpc/challenges/resolve`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${challenger.apiKey}`,
      },
      body: JSON.stringify({ json: { challengeId: challenge.id } }),
    });

    expect(conflictResponse.status).toBe(409);

    const persistedChallenge = sqlite
      .prepare('SELECT status FROM challenges WHERE id = ?')
      .get(challenge.id) as { status: string };

    expect(persistedChallenge.status).toBe('CONFIRMED_FATAL');
  });

  it('guards anonymous viewerVote isolation, concurrent vote withdrawal, and zero-write rejected cases.update', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startServer(env);

    const author = await createActor(env, serverUrl, 't5-author@example.org', 'user', sqlite);

    const voter = await createActor(env, serverUrl, 't5-voter@example.org', 'user', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const voterClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${voter.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Guard Vote and Update Isolation Case',
      oneLiner: 'Ensure anonymous reads never leak viewerVote and rejected edits do not write.',
      targetPersona: 'Security reviewers',
      category: 'security',
    });

    await voterClient.cases.vote({ caseId: created.id, value: 1 });

    const anonResponse = await fetch(`${serverUrl}/api/rpc/cases/getBySlug`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { slug: created.slug } }),
    });

    expect(anonResponse.status).toBe(200);

    expect(anonResponse.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=120',
    );

    const anonPayload = (await anonResponse.json()) as { json: { viewerVote: number } };

    expect(anonPayload.json.viewerVote).toBe(0);

    const authResponse = await fetch(`${serverUrl}/api/rpc/cases/getBySlug`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${voter.apiKey}`,
      },
      body: JSON.stringify({ json: { slug: created.slug } }),
    });

    expect(authResponse.status).toBe(200);
    expect(authResponse.headers.get('cache-control')).toBe('private, no-store');

    const authPayload = (await authResponse.json()) as { json: { viewerVote: number } };

    expect(authPayload.json.viewerVote).toBe(1);

    await Promise.all([
      voterClient.cases.vote({ caseId: created.id, value: 0 }),
      voterClient.cases.vote({ caseId: created.id, value: 0 }),
    ]);

    const repEvents = sqlite
      .prepare('SELECT delta FROM reputation_events WHERE user_id = ? AND reason = ?')
      .all(author.userId, 'CASE_VOTE_DELTA') as Array<{ delta: number }>;

    expect(repEvents.map((row) => row.delta).sort((a, b) => a - b)).toEqual([-1, 1]);

    const sentinelUpdatedAt = 1_700_000_000_000;

    sqlite
      .prepare('UPDATE cases SET updated_at = ? WHERE id = ?')
      .run(sentinelUpdatedAt, created.id);

    const forbiddenUpdate = await fetch(`${serverUrl}/api/rpc/cases/update`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${voter.apiKey}`,
      },
      body: JSON.stringify({ json: { caseId: created.id, title: 'Unauthorized Title Change' } }),
    });

    expect(forbiddenUpdate.status).toBe(403);

    const afterRejectedUpdate = sqlite
      .prepare('SELECT updated_at, edited_at FROM cases WHERE id = ?')
      .get(created.id) as { updated_at: number; edited_at: number | null };

    expect(afterRejectedUpdate.updated_at).toBe(sentinelUpdatedAt);
    expect(afterRejectedUpdate.edited_at).toBeNull();
  });
});
