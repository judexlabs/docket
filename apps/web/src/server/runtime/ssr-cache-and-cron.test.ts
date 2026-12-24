// @vitest-environment node
import type { ExecutionContext } from '@cloudflare/workers-types';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { dailyBudgets, exhibitUrlCache, panelRuns, rateLimitBuckets } from '../../db/schema.ts';
import { getUtcDateKey } from '../budgets.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { runDailyMaintenance } from './cron-maintenance.ts';
import { hasBetterAuthSessionCookie, withAnonymousSsrCache } from './ssr-cache.ts';

const BASE_TIME = Date.UTC(2026, 11, 24, 3, 17, 0);

const HOUR_MS = 60 * 60 * 1000;

const DAY_MS = 24 * HOUR_MS;

const ORIGIN = 'https://docket.judexlabs.com';

const cacheKeyOf = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const createFakeCache = () => {
  const store = new Map<string, Response>();

  const putKeys: Request[] = [];

  const counts = { match: 0, put: 0 };

  const cache = {
    match: async (req: RequestInfo | URL) => {
      counts.match += 1;

      return store.get(cacheKeyOf(req))?.clone();
    },
    put: async (req: RequestInfo | URL, res: Response) => {
      counts.put += 1;

      if (req instanceof Request) {
        putKeys.push(req);
      }

      store.set(cacheKeyOf(req), res.clone());
    },
    delete: async (req: RequestInfo | URL) => store.delete(cacheKeyOf(req)),
    add: async () => Promise.reject(new Error('Not implemented')),
    addAll: async () => Promise.reject(new Error('Not implemented')),
    keys: async () => [],
    matchAll: async () => [],
  } satisfies Cache;

  return { cache, putKeys, counts, size: () => store.size };
};

const createFakeCtx = () => {
  const pending: Promise<unknown>[] = [];

  const ctx = {
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;

  return { ctx, flush: () => Promise.all(pending) };
};

const createImmutableResponse = (body: string, headers: Record<string, string>) => {
  const baseHeaders = new Headers(headers);

  const immutableHeaders = new Proxy(baseHeaders, {
    get: (target, prop) => {
      if (prop === 'set' || prop === 'append' || prop === 'delete') {
        return () => {
          throw new TypeError("Can't modify immutable headers.");
        };
      }

      const value = Reflect.get(target, prop, target);

      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  const base = new Response(body, { status: 200 });

  return Object.create(base, {
    headers: { value: immutableHeaders },
    status: { value: 200 },
    statusText: { value: base.statusText },
    body: { value: base.body },
  }) as Response;
};

describe('hasBetterAuthSessionCookie', () => {
  it('returns false for missing, empty, unrelated, and colliding cookie names', () => {
    const negatives = [
      null,
      '',
      '   ',
      '__cf_bm=xyz; theme=dark',
      'not_better-auth.session_token=abc',
      'better-auth.session_token.extra=abc',
      'prefix__Secure-better-auth.session_token=abc',
      'better-auth.session_token',
    ];

    expect(negatives.map((header) => hasBetterAuthSessionCookie(header))).toEqual(
      negatives.map(() => false),
    );
  });

  it('returns true strictly for Better Auth session cookies', () => {
    const positives = [
      '__cf_bm=xyz; better-auth.session_token=abc',
      '__Secure-better-auth.session_token=abc',
      '  theme=dark ;  __Secure-better-auth.session_token = token-123 ',
    ];

    expect(positives.map((header) => hasBetterAuthSessionCookie(header))).toEqual(
      positives.map(() => true),
    );
  });
});

describe('withAnonymousSsrCache', () => {
  it('caches GET / and GET /cases/<slug> for anonymous requests with unrelated cookies', async () => {
    const fake = createFakeCache();

    const { ctx, flush } = createFakeCtx();

    let homeCalls = 0;

    let detailCalls = 0;

    const html = (text: string) =>
      new Response(text, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

    const homeHandler = async () => html(`<html>home-${(homeCalls += 1)}</html>`);

    const firstHome = await withAnonymousSsrCache(
      new Request(`${ORIGIN}/`, { headers: { cookie: '__cf_bm=1; theme=dark' } }),
      ctx,
      homeHandler,
      fake.cache,
    );

    await flush();

    const secondHome = await withAnonymousSsrCache(
      new Request(`${ORIGIN}/`, { headers: { cookie: '__cf_bm=2' } }),
      ctx,
      homeHandler,
      fake.cache,
    );

    expect([
      firstHome.status,
      firstHome.headers.get('cache-control'),
      fake.putKeys[0]?.headers.get('cookie'),
      await firstHome.text(),
      await secondHome.text(),
      homeCalls,
    ]).toEqual([
      200,
      'public, s-maxage=30, stale-while-revalidate=120',
      null,
      '<html>home-1</html>',
      '<html>home-1</html>',
      1,
    ]);

    const detailHandler = async () => html(`<html>case-${(detailCalls += 1)}</html>`);

    const firstDetail = await withAnonymousSsrCache(
      new Request(`${ORIGIN}/cases/demo`, { headers: { cookie: '__cf_bm=1' } }),
      ctx,
      detailHandler,
      fake.cache,
    );

    await flush();

    const secondDetail = await withAnonymousSsrCache(
      new Request(`${ORIGIN}/cases/demo`),
      ctx,
      detailHandler,
      fake.cache,
    );

    expect([
      firstDetail.headers.get('cache-control'),
      await firstDetail.text(),
      await secondDetail.text(),
      detailCalls,
    ]).toEqual([
      'public, s-maxage=30, stale-while-revalidate=120',
      '<html>case-1</html>',
      '<html>case-1</html>',
      1,
    ]);
  });

  it('bypasses cache on session cookie or Authorization header and returns private, no-store', async () => {
    const fake = createFakeCache();

    const { ctx, flush } = createFakeCtx();

    let calls = 0;

    const handler = async () =>
      createImmutableResponse(`<html>user-${(calls += 1)}</html>`, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=60',
      });

    const authCases: Array<[string, Record<string, string>]> = [
      [`${ORIGIN}/`, { cookie: '__cf_bm=1; better-auth.session_token=secret' }],
      [`${ORIGIN}/cases/demo`, { cookie: '__Secure-better-auth.session_token=secret' }],
      [`${ORIGIN}/`, { authorization: 'Bearer dk_test_key' }],
    ];

    const responses = await Promise.all(
      authCases.map(([url, headers]) =>
        withAnonymousSsrCache(new Request(url, { headers }), ctx, handler, fake.cache),
      ),
    );

    await flush();

    expect(responses.map((res) => res.headers.get('cache-control'))).toEqual([
      'private, no-store',
      'private, no-store',
      'private, no-store',
    ]);

    expect([calls, fake.counts.match, fake.counts.put]).toEqual([3, 0, 0]);
  });

  it('never caches excluded routes, nested subpaths, non-GET, non-200, Set-Cookie, or private responses', async () => {
    const fake = createFakeCache();

    const { ctx, flush } = createFakeCtx();

    const excludedPaths = [
      '/submit',
      '/settings/keys',
      '/mod',
      '/api/mcp',
      '/api/og/demo.png',
      '/cases/',
      '/cases/demo/',
      '/cases/demo/export.json',
      '/cases/demo/export.md',
      '/cases/demo%2Fexport.json',
    ];

    for (const path of excludedPaths) {
      await withAnonymousSsrCache(
        new Request(`${ORIGIN}${path}`),
        ctx,
        async () => new Response('ok'),
        fake.cache,
      );
    }

    const blocked = [
      [new Request(`${ORIGIN}/`, { method: 'POST' }), () => new Response('ok')],
      [new Request(`${ORIGIN}/cases/missing`), () => new Response('not found', { status: 404 })],
      [
        new Request(`${ORIGIN}/cases/json-response`),
        () =>
          new Response('{"ok":true}', {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
      ],
      [new Request(`${ORIGIN}/cases/no-content-type`), () => new Response('plain body')],
      [
        new Request(`${ORIGIN}/cases/with-cookie`),
        () =>
          new Response('ok', {
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'set-cookie': 'theme=light; Path=/',
            },
          }),
      ],
      [
        new Request(`${ORIGIN}/cases/private-resp`),
        () =>
          new Response('ok', {
            headers: {
              'content-type': 'text/html; charset=utf-8',
              'cache-control': 'private, no-store',
            },
          }),
      ],
    ] as const;

    for (const [req, makeRes] of blocked) {
      await withAnonymousSsrCache(req, ctx, async () => makeRes(), fake.cache);
    }

    await flush();

    expect([fake.counts.put, fake.size()]).toEqual([0, 0]);
  });

  it('swallows cache.put rejections scheduled in ctx.waitUntil', async () => {
    const { ctx, flush } = createFakeCtx();

    const failingCache = {
      match: async () => undefined,
      put: async () => Promise.reject(new Error('Cache quota exceeded')),
      delete: async () => false,
      add: async () => Promise.reject(new Error('Not implemented')),
      addAll: async () => Promise.reject(new Error('Not implemented')),
      keys: async () => [],
      matchAll: async () => [],
    } satisfies Cache;

    const response = await withAnonymousSsrCache(
      new Request(`${ORIGIN}/`),
      ctx,
      async () =>
        new Response('<html>ok</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      failingCache,
    );

    expect(response.status).toBe(200);

    await expect(flush()).resolves.toEqual([undefined]);
  });

  it('passes through safely when globalThis.caches is unavailable', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'caches');

    Object.defineProperty(globalThis, 'caches', {
      value: undefined,
      configurable: true,
      writable: true,
    });

    try {
      const { ctx } = createFakeCtx();

      const anonRes = await withAnonymousSsrCache(
        new Request(`${ORIGIN}/`),
        ctx,
        async () => new Response('<html>anon</html>'),
      );

      const authRes = await withAnonymousSsrCache(
        new Request(`${ORIGIN}/`, { headers: { cookie: 'better-auth.session_token=abc' } }),
        ctx,
        async () => new Response('<html>auth</html>'),
      );

      expect([anonRes.status, await anonRes.text(), authRes.headers.get('cache-control')]).toEqual([
        200,
        '<html>anon</html>',
        'private, no-store',
      ]);
    } finally {
      if (descriptor) {
        Object.defineProperty(globalThis, 'caches', descriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'caches');
      }
    }
  });
});

const runRow = (
  id: string,
  status: string,
  seatsCompleted: number,
  createdAt: number,
  completedAt: number | null,
) => ({
  id,
  caseId: 'case-cron-1',
  triggeredBy: 'user-cron-1',
  status,
  seatsCompleted,
  seatsTotal: 4,
  createdAt,
  completedAt,
});

const urlRow = (id: string, expiresAt: number) => ({
  normalizedUrlHash: id,
  normalizedUrl: `https://example.test/${id}`,
  httpStatus: 200,
  snapshotSha256: `sha-${id}`,
  excerptPreview: id,
  verificationStatus: 'VERIFIED',
  fetchSource: 'fetch',
  expiresAt,
  createdAt: BASE_TIME - DAY_MS,
});

const rateRow = (action: string, windowStart: number, count: number) => ({
  userId: 'user-cron-1',
  action,
  windowStart,
  count,
  updatedAt: windowStart,
});

describe('runDailyMaintenance', () => {
  it('prunes expired cache, old rate limits, old budgets, and closes stuck panel runs', async () => {
    const { d1, sqlite } = createTestD1();

    const db = createDb(d1);

    const oldTs = BASE_TIME - 10 * DAY_MS;

    sqlite.exec(`
      INSERT INTO user (id, name, email, email_verified, handle, reputation_score, role, banned, created_at, updated_at)
      VALUES ('user-cron-1', 'Cron User', 'cron@example.test', 1, 'crontest', 0, 'user', 0, ${oldTs}, ${oldTs});
      INSERT INTO cases (id, slug, author_id, title, one_liner, target_persona, category, body_json, body_text, created_at, updated_at)
      VALUES ('case-cron-1', 'case-cron-1', 'user-cron-1', 'Cron Case', 'One liner.', 'Builders', 'devtools', '{}', 'Body', ${oldTs}, ${oldTs});
    `);

    const rateCutoff = BASE_TIME - 7 * DAY_MS;

    const budgetCutoffDate = getUtcDateKey(new Date(BASE_TIME - 90 * DAY_MS));

    const oldBudgetDate = getUtcDateKey(new Date(BASE_TIME - 91 * DAY_MS));

    const todayDate = getUtcDateKey(new Date(BASE_TIME));

    const budgetRow = (dateUtc: string, updatedAt: number, usedCount: number) => ({
      dateUtc,
      resource: 'ai_eval',
      usedCount,
      updatedAt,
    });

    await Promise.all([
      db
        .insert(exhibitUrlCache)
        .values([
          urlRow('url-expired', BASE_TIME - 1),
          urlRow('url-boundary', BASE_TIME),
          urlRow('url-fresh', BASE_TIME + DAY_MS),
        ]),
      db
        .insert(rateLimitBuckets)
        .values([
          rateRow('case:create', rateCutoff - 1, 2),
          rateRow('case:create', rateCutoff, 1),
          rateRow('exhibit:add', BASE_TIME - HOUR_MS, 3),
        ]),
      db
        .insert(dailyBudgets)
        .values([
          budgetRow(oldBudgetDate, BASE_TIME - 91 * DAY_MS, 5),
          budgetRow(budgetCutoffDate, BASE_TIME - 90 * DAY_MS, 4),
          budgetRow(todayDate, BASE_TIME, 2),
        ]),
      db
        .insert(panelRuns)
        .values([
          runRow('run-stuck-queued-0', 'QUEUED', 0, BASE_TIME - HOUR_MS - 1, null),
          runRow('run-stuck-running-partial', 'RUNNING', 2, BASE_TIME - 2 * HOUR_MS, null),
          runRow('run-fresh-queued', 'QUEUED', 0, BASE_TIME - HOUR_MS, null),
          runRow('run-completed', 'COMPLETED', 4, BASE_TIME - 3 * HOUR_MS, BASE_TIME - 2 * HOUR_MS),
        ]),
    ]);

    const summary = await runDailyMaintenance(db, BASE_TIME);

    expect(summary).toEqual({
      expiredUrlCacheDeleted: 1,
      staleRateLimitsDeleted: 1,
      staleBudgetsDeleted: 1,
      stuckPanelRunsClosed: 2,
    });

    const [cacheRows, rateRows, budgetRows, runRows] = await Promise.all([
      db.select({ hash: exhibitUrlCache.normalizedUrlHash }).from(exhibitUrlCache),
      db.select({ windowStart: rateLimitBuckets.windowStart }).from(rateLimitBuckets),
      db.select({ dateUtc: dailyBudgets.dateUtc }).from(dailyBudgets),
      db
        .select({
          id: panelRuns.id,
          status: panelRuns.status,
          completedAt: panelRuns.completedAt,
          errorMessage: panelRuns.errorMessage,
        })
        .from(panelRuns),
    ]);

    const timeoutMsg = 'Timed out during background panel review.';

    expect(cacheRows.map((row) => row.hash).sort()).toEqual(['url-boundary', 'url-fresh']);

    expect(rateRows.map((row) => row.windowStart).sort((a, b) => a - b)).toEqual([
      rateCutoff,
      BASE_TIME - HOUR_MS,
    ]);

    expect(budgetRows.map((row) => row.dateUtc).sort()).toEqual([budgetCutoffDate, todayDate]);

    expect(runRows.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      {
        id: 'run-completed',
        status: 'COMPLETED',
        completedAt: BASE_TIME - 2 * HOUR_MS,
        errorMessage: null,
      },
      { id: 'run-fresh-queued', status: 'QUEUED', completedAt: null, errorMessage: null },
      {
        id: 'run-stuck-queued-0',
        status: 'FAILED',
        completedAt: BASE_TIME,
        errorMessage: timeoutMsg,
      },
      {
        id: 'run-stuck-running-partial',
        status: 'PARTIAL',
        completedAt: BASE_TIME,
        errorMessage: timeoutMsg,
      },
    ]);
  });
});
