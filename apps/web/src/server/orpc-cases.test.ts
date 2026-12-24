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

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-orpc-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
    ...overrides,
  } satisfies DocketEnv;
}

async function startRpcServer(env: DocketEnv) {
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

    const requestUrl = `${serverUrl}${req.url ?? '/'}`;

    const request = new Request(requestUrl, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });

    const response = await handleRpcRequest(request, {
      ...env,
      BETTER_AUTH_URL: serverUrl,
    });

    res.statusCode = response.status;

    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    const responseBytes = Buffer.from(await response.arrayBuffer());

    res.end(responseBytes);
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address() as AddressInfo;

  serverUrl = `http://127.0.0.1:${address.port}`;

  return { server, serverUrl };
}

async function createSessionAndKey(
  env: DocketEnv,
  serverUrl: string,
  email: string,
  role: 'user' | 'mod' | 'admin' = 'user',
  sqlite?: ReturnType<typeof createTestD1>['sqlite'],
) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(
    runtimeEnv,
    {
      email,
      name: email.split('@')[0] ?? 'User',
      ...(role !== 'user' ? { role } : {}),
    },
    sqlite,
  );

  const auth = createAuth(runtimeEnv);

  const key = await auth.api.createApiKey({
    body: {
      name: `${email}-agent`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, cookie: session.cookie, apiKey: key.key };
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

describe('oRPC API routers and HTTP security guards', () => {
  it('enforces POST-only on /api/rpc and strict same-origin CSRF checks on cookie auth', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(env, serverUrl, 'csrf@example.org');

    for (const method of ['GET', 'PUT', 'PATCH', 'DELETE']) {
      const response = await fetch(`${serverUrl}/api/rpc/cases/list`, { method });

      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
    }

    const missingOrigin = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: author.cookie,
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(missingOrigin.status).toBe(403);

    const evilOrigin = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: author.cookie,
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(evilOrigin.status).toBe(403);

    const apiKeyNoOrigin = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${author.apiKey}`,
      },
      body: JSON.stringify({ json: {} }),
    });

    expect(apiKeyNoOrigin.status).toBe(200);

    const cookieSameOrigin = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { cookie: author.cookie, origin: serverUrl },
    });

    const listRes = await cookieSameOrigin.cases.list({});

    expect(listRes.items).toEqual([]);
  });

  it('prevents author from self-promoting to VIABLE or resolving another user challenge', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(env, serverUrl, 'author@example.org', 'user', sqlite);

    const challenger = await createSessionAndKey(
      env,
      serverUrl,
      'challenger@example.org',
      'user',
      sqlite,
    );

    const moderator = await createSessionAndKey(env, serverUrl, 'mod@example.org', 'mod', sqlite);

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
      headers: { authorization: `Bearer ${moderator.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Automated Invoice Reconciliation Docket',
      oneLiner: 'Reconcile vendor PDF invoices with bank feeds in seconds.',
      targetPersona: 'Small agency finance leads',
      category: 'fintech',
      bodyJson: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Manual matching hurts.' }] },
        ],
      },
    });

    expect(created.lifecycleState).toBe('FILED');

    await expect(
      authorClient.cases.setLifecycleState({
        caseId: created.id,
        targetState: 'VIABLE',
      }),
    ).rejects.toThrow(/automated evaluation|system/i);

    const exhibit = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/forum/invoice-pain',
      excerptText: 'We spend six hours weekly matching vendor invoices manually.',
    });

    await modClient.exhibits.verify({
      exhibitId: exhibit.id,
      verificationStatus: 'VERIFIED',
      httpStatus: 200,
    });

    const evaluation = await authorClient.evaluations.trigger({
      caseId: created.id,
      panelRole: 'INTAKE_TRIAGE',
    });

    expect(evaluation.panelRole).toBe('INTAKE_TRIAGE');

    const challenge = await challengerClient.challenges.add({
      caseId: created.id,
      basis: 'EVIDENCE',
      riskCode: 'REGULATORY_LOCKIN',
      severity: 'CRITICAL',
      rationale: 'Bank API aggregation requires expensive compliance certification first.',
      linkedExhibitIds: [exhibit.id],
    });

    const afterChallenge = await authorClient.cases.getBySlug({ slug: created.slug });

    expect(afterChallenge.lifecycleState).toBe('CHALLENGED');

    await expect(authorClient.challenges.resolve({ challengeId: challenge.id })).rejects.toThrow(
      /challenger|moderator|admin/i,
    );

    const resolved = await challengerClient.challenges.resolve({ challengeId: challenge.id });

    expect(resolved.status).toBe('ADDRESSED');

    const afterResolve = await authorClient.cases.getBySlug({ slug: created.slug });

    expect(afterResolve.lifecycleState).toBe('VIABLE');
  });

  it('uses FTS5 search, clamps limit <= 50, and emits Cache-Control on anonymous reads', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(env, serverUrl, 'search@example.org', 'user', sqlite);

    const insertCase = sqlite.prepare(
      `INSERT INTO cases (
         id, slug, author_id, title, one_liner, target_persona, category,
         body_json, body_text, lifecycle_state, quality_tier, heat_score,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'FILED', 'UNVERIFIED', ?, ?, ?)`,
    );

    const baseTime = Date.now();

    for (let i = 1; i <= 52; i += 1) {
      const title = i === 25 ? 'Quantum Espresso Telemetry Case' : `Routine Backlog Item ${i}`;

      insertCase.run(
        `case_seed_${i}`,
        `case-seed-${i}`,
        author.userId,
        title,
        `Structured case summary for backlog validation record ${i}.`,
        'Independent developers',
        i === 25 ? 'hardware' : 'devtools',
        JSON.stringify({ type: 'doc', content: [] }),
        `Body copy for record ${i}.`,
        i,
        baseTime + i * 1000,
        baseTime + i * 1000,
      );
    }

    const anonListResponse = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { limit: 200, sort: 'newest' } }),
    });

    expect(anonListResponse.status).toBe(200);

    expect(anonListResponse.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=120',
    );

    const anonListBody = (await anonListResponse.json()) as {
      json: { items: Array<{ slug: string; title: string }>; nextCursor: string | null };
    };

    expect(anonListBody.json.items).toHaveLength(50);
    expect(anonListBody.json.nextCursor).not.toBeNull();

    const anonClient = createDocketRpcClient({ baseUrl: serverUrl });

    const ftsHits = await anonClient.cases.list({ query: 'Quantum Espresso', limit: 20 });

    expect(ftsHits.items).toHaveLength(1);
    expect(ftsHits.items[0]?.title).toBe('Quantum Espresso Telemetry Case');

    const safeSpecialChars = await anonClient.cases.list({
      query: '"Quantum" OR DROP* (test)',
      limit: 20,
    });

    expect(safeSpecialChars.items.length).toBeGreaterThanOrEqual(0);

    const getBySlugResponse = await fetch(`${serverUrl}/api/rpc/cases/getBySlug`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: { slug: ftsHits.items[0]!.slug } }),
    });

    expect(getBySlugResponse.status).toBe(200);

    expect(getBySlugResponse.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=120',
    );
  });

  it('rejects mutations with 503 during MAINTENANCE_READ_ONLY while allowing reads', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, { MAINTENANCE_READ_ONLY: 'true' });

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const actor = await createSessionAndKey(env, serverUrl, 'maint@example.org');

    const readResponse = await fetch(`${serverUrl}/api/rpc/cases/list`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ json: {} }),
    });

    expect(readResponse.status).toBe(200);

    const writeResponse = await fetch(`${serverUrl}/api/rpc/cases/create`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
      },
      body: JSON.stringify({
        json: {
          title: 'Blocked During Maintenance',
          oneLiner: 'This mutation must return 503 service unavailable.',
          targetPersona: 'Operators',
          category: 'ops',
        },
      }),
    });

    expect(writeResponse.status).toBe(503);
  });

  it('supports comments, precedents, votes, and session-only apiKeys management', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const actor = await createSessionAndKey(env, serverUrl, 'full@example.org', 'user', sqlite);

    const apiKeyClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const sessionClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { cookie: actor.cookie, origin: serverUrl },
    });

    const created = await apiKeyClient.cases.create({
      title: 'Local SQLite Backup Verifier',
      oneLiner: 'Automated checksum and restore verification for self-hosted apps.',
      targetPersona: 'Self-hosting engineers',
      category: 'infra',
    });

    const rootComment = await apiKeyClient.comments.add({
      caseId: created.id,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Great scope.' }] }],
      },
    });

    const reply = await apiKeyClient.comments.add({
      caseId: created.id,
      parentId: rootComment.id,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Seconding this.' }] }],
      },
    });

    await expect(
      apiKeyClient.comments.add({
        caseId: created.id,
        parentId: reply.id,
        bodyJson: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Too deep.' }] }],
        },
      }),
    ).rejects.toThrow(/nested|replies/i);

    const voteResult = await apiKeyClient.cases.vote({ caseId: created.id, value: 1 });

    expect(voteResult.voteScore).toBe(1);

    const precedent = await apiKeyClient.precedents.add({
      caseId: created.id,
      name: 'Litestream Check Tool',
      repoUrl: 'https://github.com/example/sqlite-check',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Shipped and actively verifying hourly backups in production.',
    });

    expect(precedent.outcome).toBe('SHIPPED_ACTIVE');
    expect(precedent.verificationStatus).toBe('PENDING');

    const refreshed = await apiKeyClient.cases.getBySlug({ slug: created.slug });

    expect(refreshed.lifecycleState).toBe('FILED');
    expect(refreshed.qualityTier).toBe('UNVERIFIED');
    expect(refreshed.precedentCount).toBe(0);
    expect(refreshed.comments).toHaveLength(2);

    await expect(apiKeyClient.apiKeys.list({})).rejects.toThrow(/session/i);

    const newKey = await sessionClient.apiKeys.create({
      name: 'ci-agent',
      scopes: ['cases:read', 'mcp:read'],
    });

    expect(newKey.key.startsWith('dk_')).toBe(true);

    const listed = await sessionClient.apiKeys.list({});

    expect(listed.keys.some((item) => item.id === newKey.id)).toBe(true);

    const revoked = await sessionClient.apiKeys.revoke({ keyId: newKey.id });

    expect(revoked.success).toBe(true);

    const originlessClient = createDocketRpcClient();

    await expect(originlessClient.cases.list({})).rejects.toThrow(/base URL/i);
  });

  it('returns contributor handles, viewerVote, and handles vote withdrawal and author rep sync', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(
      env,
      serverUrl,
      'attr-author@example.org',
      'user',
      sqlite,
    );

    const challenger = await createSessionAndKey(
      env,
      serverUrl,
      'attr-chal@example.org',
      'user',
      sqlite,
    );

    const voter = await createSessionAndKey(
      env,
      serverUrl,
      'attr-voter@example.org',
      'user',
      sqlite,
    );

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const challengerClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${challenger.apiKey}` },
    });

    const voterClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${voter.apiKey}` },
    });

    const anonClient = createDocketRpcClient({ baseUrl: serverUrl });

    const created = await authorClient.cases.create({
      title: 'Contributor Attribution Case',
      oneLiner: 'Verify contributor handles and vote withdrawal semantics.',
      targetPersona: 'Community reviewers',
      category: 'devtools',
    });

    const exhibit = await challengerClient.exhibits.add({
      caseId: created.id,
      signalType: 'FIELD_DATA',
      sourceUrl: 'https://example.com/contrib-signal',
      excerptText: 'Teams repeatedly ask who submitted each piece of evidence.',
    });

    await challengerClient.challenges.add({
      caseId: created.id,
      basis: 'EVIDENCE',
      riskCode: 'ATTRIBUTION_GAP',
      severity: 'MEDIUM',
      rationale: 'Missing handles make peer review accountability difficult.',
      linkedExhibitIds: [exhibit.id],
    });

    await challengerClient.precedents.add({
      caseId: created.id,
      name: 'Peer Ledger',
      outcome: 'IN_PROGRESS',
      summary: 'Active prototype tracking contributor provenance per item.',
    });

    await challengerClient.comments.add({
      caseId: created.id,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Handle check.' }] }],
      },
    });

    const challengerRow = sqlite
      .prepare('SELECT handle, name FROM user WHERE id = ?')
      .get(challenger.userId) as { handle: string; name: string };

    await voterClient.cases.vote({ caseId: created.id, value: 1 });

    const voterDossier = await voterClient.cases.getBySlug({ slug: created.slug });

    expect(voterDossier.viewerVote).toBe(1);
    expect(voterDossier.dismissReason).toBeNull();
    expect(voterDossier.editedAt).toBeNull();

    expect(voterDossier.exhibits[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    expect(voterDossier.challenges[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    expect(voterDossier.precedents[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    expect(voterDossier.comments[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    const [exhibitsList, commentsList, precedentsList] = await Promise.all([
      anonClient.exhibits.listByCase({ caseId: created.id }),
      anonClient.comments.listByCase({ caseId: created.id }),
      anonClient.precedents.listByCase({ caseId: created.id }),
    ]);

    expect(exhibitsList[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    expect(commentsList[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    expect(precedentsList[0]).toMatchObject({
      authorHandle: challengerRow.handle,
      authorName: challengerRow.name,
    });

    const anonDossier = await anonClient.cases.getBySlug({ slug: created.slug });

    expect(anonDossier.viewerVote).toBe(0);

    const authorBeforeWithdraw = sqlite
      .prepare('SELECT reputation_score FROM user WHERE id = ?')
      .get(author.userId) as { reputation_score: number };

    expect(authorBeforeWithdraw.reputation_score).toBe(1);

    const withdrawn = await voterClient.cases.vote({ caseId: created.id, value: 0 });

    expect(withdrawn.value).toBe(0);
    expect(withdrawn.voteScore).toBe(0);

    const voteRowsAfterWithdraw = sqlite
      .prepare('SELECT value FROM case_votes WHERE case_id = ? AND user_id = ?')
      .all(created.id, voter.userId);

    expect(voteRowsAfterWithdraw).toHaveLength(0);

    const authorAfterWithdraw = sqlite
      .prepare('SELECT reputation_score FROM user WHERE id = ?')
      .get(author.userId) as { reputation_score: number };

    expect(authorAfterWithdraw.reputation_score).toBe(0);

    const afterWithdrawDossier = await voterClient.cases.getBySlug({ slug: created.slug });

    expect(afterWithdrawDossier.viewerVote).toBe(0);
  });

  it('supports cases.update with FTS5 sync and VIABLE -> EXAMINING demotion on substantive edit', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(
      env,
      serverUrl,
      'upd-author@example.org',
      'user',
      sqlite,
    );

    const other = await createSessionAndKey(
      env,
      serverUrl,
      'upd-other@example.org',
      'user',
      sqlite,
    );

    const mod = await createSessionAndKey(env, serverUrl, 'upd-mod@example.org', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const otherClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${other.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Original Invoice Copilot',
      oneLiner: 'Automate monthly invoice triage for lean finance teams.',
      targetPersona: 'Agency controllers',
      category: 'fintech',
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original body copy.' }] }],
      },
    });

    const exhibit = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/update-exhibit',
      excerptText: 'Controllers waste hours matching line items every Friday.',
    });

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' });

    sqlite.prepare("UPDATE cases SET lifecycle_state = 'VIABLE' WHERE id = ?").run(created.id);

    await expect(
      otherClient.cases.update({ caseId: created.id, title: 'Hijacked Case Title' }),
    ).rejects.toThrow(/not permitted/i);

    const unchanged = await authorClient.cases.update({
      caseId: created.id,
      title: '  Original Invoice Copilot  ',
    });

    expect(unchanged.lifecycleState).toBe('VIABLE');
    expect(unchanged.editedAt).toBeNull();

    const categoryOnly = await authorClient.cases.update({
      caseId: created.id,
      category: 'finance-ops',
    });

    expect(categoryOnly.category).toBe('finance-ops');
    expect(categoryOnly.lifecycleState).toBe('VIABLE');
    expect(categoryOnly.editedAt).toBeNull();

    const updated = await authorClient.cases.update({
      caseId: created.id,
      title: 'Revised Telemetry Warehouse',
      bodyJson: {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'Zirconium pipeline benchmark note.' }],
          },
        ],
      },
    });

    expect(updated.title).toBe('Revised Telemetry Warehouse');
    expect(updated.lifecycleState).toBe('EXAMINING');
    expect(updated.editedAt).not.toBeNull();

    const ftsHits = await authorClient.cases.list({ query: 'Zirconium' });

    expect(ftsHits.items.some((item) => item.id === created.id)).toBe(true);

    const refreshed = await authorClient.cases.getBySlug({ slug: created.slug });

    expect(refreshed.editedAt).toBe(updated.editedAt);
    expect(refreshed.lifecycleState).toBe('EXAMINING');

    await authorClient.cases.dismiss({ caseId: created.id });

    await expect(
      modClient.cases.update({ caseId: created.id, title: 'Edit Dismissed Case' }),
    ).rejects.toThrow(/dismissed|precedent/i);

    const precedentCase = await authorClient.cases.create({
      title: 'Locked Precedent Case',
      oneLiner: 'Ensure precedent cases remain immutable after terminal outcome.',
      targetPersona: 'Builders',
      category: 'devtools',
    });

    await modClient.precedents.add({
      caseId: precedentCase.id,
      name: 'Shipped Tool',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Already shipped and locked in precedent state.',
    });

    await expect(
      modClient.cases.update({ caseId: precedentCase.id, title: 'Edit Precedent Case' }),
    ).rejects.toThrow(/dismissed|precedent/i);
  });

  it('persists dismissReason and awards +10 rep only when substantive preconditions hold', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const { server, serverUrl } = await startRpcServer(env);

    activeServers.push(server);

    const author = await createSessionAndKey(
      env,
      serverUrl,
      'dsm-author@example.org',
      'user',
      sqlite,
    );

    const mod = await createSessionAndKey(env, serverUrl, 'dsm-mod@example.org', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const emptyCase = await authorClient.cases.create({
      title: 'Empty Case Dismissal',
      oneLiner: 'Should persist reason without granting honest self-dismiss rep.',
      targetPersona: 'Founders',
      category: 'ops',
    });

    const emptyReason = 'Killed early after private interviews confirmed weak urgency.';

    await authorClient.cases.dismiss({ caseId: emptyCase.id, reason: emptyReason });

    const emptyDossier = await authorClient.cases.getBySlug({ slug: emptyCase.slug });

    expect(emptyDossier.dismissReason).toBe(emptyReason);

    const repAfterEmpty = sqlite
      .prepare('SELECT reputation_score FROM user WHERE id = ?')
      .get(author.userId) as { reputation_score: number };

    expect(repAfterEmpty.reputation_score).toBe(0);

    const shortReasonCase = await authorClient.cases.create({
      title: 'Short Reason Dismissal',
      oneLiner: 'Has verified exhibit but reason is shorter than 20 chars.',
      targetPersona: 'Founders',
      category: 'ops',
    });

    const shortExh = await authorClient.exhibits.add({
      caseId: shortReasonCase.id,
      signalType: 'FIELD_DATA',
      sourceUrl: 'https://example.com/short-reason',
      excerptText: 'Evidence exists but dismiss reason is intentionally too brief.',
    });

    await modClient.exhibits.verify({ exhibitId: shortExh.id, verificationStatus: 'VERIFIED' });

    await authorClient.cases.dismiss({
      caseId: shortReasonCase.id,
      reason:
        'No buyers.\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B\u200B',
    });

    const shortDossier = await authorClient.cases.getBySlug({ slug: shortReasonCase.slug });

    expect(shortDossier.dismissReason).toBe('No buyers.');

    const repAfterShort = sqlite
      .prepare('SELECT reputation_score FROM user WHERE id = ?')
      .get(author.userId) as { reputation_score: number };

    expect(repAfterShort.reputation_score).toBe(5);

    const earnedCase = await authorClient.cases.create({
      title: 'Substantive Self-Dismiss Case',
      oneLiner: 'Has verified exhibit and detailed falsification reason.',
      targetPersona: 'Finance leads',
      category: 'fintech',
    });

    const earnedExh = await authorClient.exhibits.add({
      caseId: earnedCase.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/earned-dismiss',
      excerptText: 'Incumbent ERP bundled the feature free after Q2 release.',
    });

    await modClient.exhibits.verify({ exhibitId: earnedExh.id, verificationStatus: 'VERIFIED' });

    const fullReason = 'Incumbent ERP bundled this workflow at zero cost in Q2 release.';

    await authorClient.cases.dismiss({ caseId: earnedCase.id, reason: fullReason });

    const earnedDossier = await authorClient.cases.getBySlug({ slug: earnedCase.slug });

    expect(earnedDossier.dismissReason).toBe(fullReason);

    const repAfterEarned = sqlite
      .prepare('SELECT reputation_score FROM user WHERE id = ?')
      .get(author.userId) as { reputation_score: number };

    expect(repAfterEarned.reputation_score).toBe(20);
  });
});
