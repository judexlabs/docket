// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDocketRpcClient } from '../../lib/orpc-client.ts';
import type { DocketEnv } from '../env.ts';
import { createTestUserSession } from '../test-auth-helpers.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { buildSimilarFts5Query } from './cases-read.ts';
import { handleRpcRequest } from './handler.ts';

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-similar-secret-0123456789abcdef0123456',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
    ...overrides,
  } satisfies DocketEnv;
}

const activeServers: Array<ReturnType<typeof createServer>> = [];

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

    const request = new Request(`${serverUrl}${req.url ?? '/'}`, {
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

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });

  activeServers.push(server);

  const address = server.address() as AddressInfo;

  serverUrl = `http://127.0.0.1:${address.port}`;

  return { server, serverUrl };
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe('buildSimilarFts5Query', () => {
  it('filters stop words, deduplicates keywords, caps at 12 tokens, and formats FTS5 OR query', () => {
    expect(buildSimilarFts5Query('the and for with a', 'to of in on')).toBeNull();

    const query = buildSimilarFts5Query(
      'Automated Freight Detention Ledger for Freight Brokers',
      'Matches warehouse gate logs with carrier detention invoices and detention claims plus alpha beta gamma delta epsilon zeta eta theta iota',
    );

    expect(query).toBe(
      '"automated"* OR "freight"* OR "detention"* OR "ledger"* OR "brokers"* OR "matches"* OR "warehouse"* OR "gate"* OR "logs"* OR "carrier"* OR "invoices"* OR "claims"*',
    );
  });
});

describe('cases.findSimilar oRPC', () => {
  it('ranks DISMISSED -> PRECEDENT -> CHALLENGED -> VIABLE -> others, excludes hidden/deleted, and caps at 5', async () => {
    const { d1, sqlite } = createTestD1();

    const env = createBaseEnv(d1);

    const { serverUrl } = await startRpcServer(env);

    const session = await createTestUserSession(
      { ...env, BETTER_AUTH_URL: serverUrl },
      { email: 'author@example.com', name: 'Author', handle: 'author' },
      sqlite,
    );

    const now = Date.now();

    const insertStmt = sqlite.prepare(`
      INSERT INTO cases (
        id, slug, author_id, title, one_liner, target_persona, category,
        body_json, body_text, lifecycle_state, quality_tier,
        score_composite, score_evidence, score_market, score_moat, score_risk,
        heat_score, dismiss_reason, hidden_at, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const emptyBody = JSON.stringify({ type: 'doc', content: [] });

    const seedRows: Array<{
      id: string;
      slug: string;
      title: string;
      oneLiner: string;
      targetPersona?: string;
      state: string;
      tier: string;
      score: number;
      heat: number;
      dismissReason: string | null;
      hiddenAt: number | null;
      deletedAt: number | null;
    }> = [
      {
        id: 'case_viable_high',
        slug: 'freight-viable-high',
        title: 'Freight invoice audit workflow',
        oneLiner: 'Automates freight billing checks.',
        state: 'VIABLE',
        tier: 'EVIDENCED',
        score: 78,
        heat: 99,
        dismissReason: null,
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_filed',
        slug: 'freight-filed',
        title: 'Freight dock scheduling helper',
        oneLiner: 'Helps small warehouses schedule freight.',
        state: 'FILED',
        tier: 'UNVERIFIED',
        score: 52,
        heat: 80,
        dismissReason: null,
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_challenged',
        slug: 'freight-challenged',
        title: 'Freight detention tracker',
        oneLiner: 'Tracks carrier detention penalties.',
        state: 'CHALLENGED',
        tier: 'STRESS_TESTED',
        score: 64,
        heat: 40,
        dismissReason: null,
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_precedent',
        slug: 'freight-precedent',
        title: 'Freight manifest parser',
        oneLiner: 'Parses freight bills of lading.',
        state: 'PRECEDENT',
        tier: 'PRECEDENT_BACKED',
        score: 84,
        heat: 30,
        dismissReason: null,
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_dismissed_low',
        slug: 'freight-dismissed-low',
        title: 'Freight detention ledger v1',
        oneLiner: 'Detention reconciliation for brokers.',
        state: 'DISMISSED',
        tier: 'STRESS_TESTED',
        score: 61,
        heat: 10,
        dismissReason: 'Incumbent TMS added free detention reconciliation.',
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_dismissed_high',
        slug: 'freight-dismissed-high',
        title: 'Freight detention ledger v2',
        oneLiner: 'Detention claims automation.',
        state: 'DISMISSED',
        tier: 'EVIDENCED',
        score: 70,
        heat: 50,
        dismissReason: 'Brokers refused API access to carrier portals.',
        hiddenAt: null,
        deletedAt: null,
      },
      {
        id: 'case_hidden',
        slug: 'freight-hidden',
        title: 'Hidden freight detention tool',
        oneLiner: 'Should never appear in similar matches.',
        state: 'DISMISSED',
        tier: 'UNVERIFIED',
        score: 90,
        heat: 500,
        dismissReason: 'Hidden spam.',
        hiddenAt: now,
        deletedAt: null,
      },
      {
        id: 'case_deleted',
        slug: 'freight-deleted',
        title: 'Deleted freight detention tool',
        oneLiner: 'Should never appear in similar matches.',
        state: 'DISMISSED',
        tier: 'UNVERIFIED',
        score: 95,
        heat: 600,
        dismissReason: 'Deleted.',
        hiddenAt: null,
        deletedAt: now,
      },
      {
        id: 'case_unrelated',
        slug: 'unrelated-garden-app',
        title: 'Backyard tomato watering sensor',
        oneLiner: 'Soil moisture probe for home gardeners.',
        targetPersona: 'Home gardeners',
        state: 'DISMISSED',
        tier: 'UNVERIFIED',
        score: 50,
        heat: 100,
        dismissReason: 'Hardware margins too low.',
        hiddenAt: null,
        deletedAt: null,
      },
    ];

    for (const row of seedRows) {
      insertStmt.run(
        row.id,
        row.slug,
        session.userId,
        row.title,
        row.oneLiner,
        row.targetPersona ?? 'Freight brokers',
        'workflow',
        emptyBody,
        row.oneLiner,
        row.state,
        row.tier,
        row.score,
        row.score,
        row.score,
        row.score,
        30,
        row.heat,
        row.dismissReason,
        row.hiddenAt,
        row.deletedAt,
        now,
        now,
      );
    }

    let lastCacheControl = '';

    const client = createDocketRpcClient({
      baseUrl: serverUrl,
      fetch: async (input, init) => {
        const res = await globalThis.fetch(input, init);

        lastCacheControl = res.headers.get('cache-control') ?? '';

        return res;
      },
    });

    const matches = await client.cases.findSimilar({
      title: 'Freight detention ledger',
      oneLiner: 'Automated detention claims for freight brokers',
      limit: 10,
    });

    expect(lastCacheControl).toBe('public, s-maxage=15');
    expect(matches).toHaveLength(5);

    expect(matches.map((item) => item.id)).toEqual([
      'case_dismissed_high',
      'case_dismissed_low',
      'case_precedent',
      'case_challenged',
      'case_viable_high',
    ]);

    expect(matches[0]).toEqual({
      id: 'case_dismissed_high',
      slug: 'freight-dismissed-high',
      title: 'Freight detention ledger v2',
      oneLiner: 'Detention claims automation.',
      lifecycleState: 'DISMISSED',
      qualityTier: 'EVIDENCED',
      scoreComposite: 70,
      dismissReason: 'Brokers refused API access to carrier portals.',
    });

    const authClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: {
        cookie: session.cookie,
        origin: serverUrl,
      },
      fetch: async (input, init) => {
        const res = await globalThis.fetch(input, init);

        lastCacheControl = res.headers.get('cache-control') ?? '';

        return res;
      },
    });

    const limitedMatches = await authClient.cases.findSimilar({
      title: 'Freight detention',
      limit: 2,
    });

    expect(lastCacheControl).toBe('private, no-store');
    expect(limitedMatches).toHaveLength(2);

    expect(limitedMatches.map((item) => item.id)).toEqual([
      'case_dismissed_high',
      'case_dismissed_low',
    ]);
  });
});
