// @vitest-environment node
import type { R2Bucket } from '@cloudflare/workers-types';
import { sha256Hex, validateExhibitUrl } from '@judexlabs/docket-protocol';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { exhibitUrlCache } from '../db/schema.ts';
import { getUtcDateKey, tryConsumeDailyBudget } from './budgets.ts';
import type { DocketEnv } from './env.ts';
import { verifyExhibitUrl } from './exhibit-fetcher.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

function seedUser(sqlite: ReturnType<typeof createTestD1>['sqlite'], id = 'u_1') {
  const now = Date.now();

  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, handle, role, banned, reputation_score, created_at, updated_at)
       VALUES (?, 'Verifier User', ?, 1, ?, 'user', 0, 0, ?, ?)`,
    )
    .run(id, `${id}@example.org`, `handle-${id}`, now, now);
}

function makeEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
    ENABLE_BROWSER_RUN: 'false',
    MAX_DAILY_BROWSER_RUNS: '20',
    ...overrides,
  } satisfies DocketEnv;
}

function createFakeBucket() {
  const stored = new Map<string, Uint8Array>();

  const bucket = {
    async put(key: string, value: string | ArrayBuffer | ArrayBufferView) {
      let bytes: Uint8Array;

      if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value);
      } else {
        bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      }

      stored.set(key, bytes);

      return null;
    },
  } as unknown as R2Bucket;

  return { bucket, stored };
}

function longText(prefix: string, minChars = 260) {
  return `${prefix} ${'evidence signal '.repeat(Math.ceil(minChars / 16))}`.slice(0, minChars);
}

describe('verifyExhibitUrl', () => {
  it('returns cached result on 24h exhibitUrlCache hit without calling fetchFn or browser', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const nowMs = Date.UTC(2026, 11, 21, 12, 0, 0);

    const checked = validateExhibitUrl('https://example.com/issue/42');

    expect(checked.ok).toBe(true);

    if (!checked.ok) {
      return;
    }

    const digest = await sha256Hex('Cached complaint excerpt');

    await db.insert(exhibitUrlCache).values({
      normalizedUrlHash: checked.urlHash,
      normalizedUrl: checked.normalizedUrl,
      httpStatus: 200,
      snapshotSha256: digest,
      excerptPreview: 'Cached complaint excerpt',
      verificationStatus: 'VERIFIED',
      expiresAt: nowMs + 60_000,
      createdAt: nowMs - 60_000,
    });

    let fetchCalls = 0;

    let browserCalls = 0;

    const result = await verifyExhibitUrl('https://example.com/issue/42#comment-1', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true' }),
      nowMs,
      fetchFn: async () => {
        fetchCalls += 1;

        return new Response('should not run', { status: 200 });
      },
      browser: {
        async renderText() {
          browserCalls += 1;

          return 'should not run';
        },
      },
    });

    expect(fetchCalls).toBe(0);
    expect(browserCalls).toBe(0);
    expect(result.source).toBe('cache');
    expect(result.verificationStatus).toBe('VERIFIED');
    expect(result.snapshotSha256).toBe(digest);
    expect(result.excerptText).toBe('Cached complaint excerpt');
  });

  it('blocks redirect from https://example.com to cloud metadata IP', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const seenUrls: string[] = [];

    let browserCalls = 0;

    const result = await verifyExhibitUrl('https://example.com/start', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true' }),
      fetchFn: async (input) => {
        const href =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

        seenUrls.push(href);

        return new Response(null, {
          status: 302,
          headers: { location: 'https://169.254.169.254/latest/meta-data' },
        });
      },
      browser: {
        async renderText() {
          browserCalls += 1;

          return 'should never run';
        },
      },
    });

    expect(seenUrls).toEqual(['https://example.com/start']);
    expect(browserCalls).toBe(0);
    expect(result.source).toBe('blocked');
    expect(result.verificationStatus).toBe('UNVERIFIED');
    expect(result.degradedReason).toMatch(/private|local|reserved/i);
  });

  it('enforces max 3 redirects cleanly', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    let hop = 0;

    const result = await verifyExhibitUrl('https://example.com/hop/0', {
      db,
      env: makeEnv(d1),
      fetchFn: async () => {
        hop += 1;

        return new Response(null, {
          status: 302,
          headers: { location: `https://example.com/hop/${hop}` },
        });
      },
    });

    expect(hop).toBe(4);
    expect(result.verificationStatus).toBe('UNVERIFIED');
    expect(result.source).toBe('error');
    expect(result.degradedReason).toMatch(/redirect/i);
  });

  it('skips browser when L1 fetch yields at least 200 sanitized chars', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    let browserCalls = 0;

    const html = `<html><head><script>alert(1)</script><style>body{}</style></head><body><main><p>${longText('Issue report:', 260)}</p></main></body></html>`;

    const result = await verifyExhibitUrl('https://example.com/static-doc', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true', MAX_DAILY_BROWSER_RUNS: '10' }),
      fetchFn: async () =>
        new Response(html, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
      browser: {
        async renderText() {
          browserCalls += 1;

          return 'unused browser output';
        },
      },
    });

    expect(browserCalls).toBe(0);
    expect(result.source).toBe('fetch');
    expect(result.verificationStatus).toBe('VERIFIED');
    expect(result.excerptText).not.toContain('<script>');
    expect(result.excerptText).not.toContain('alert(1)');
    expect(result.excerptText.length).toBeGreaterThanOrEqual(200);
  });

  it('escalates to browser when L1 yields under 200 chars and budget allows', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUser(sqlite, 'u_browser');

    const db = createDb(d1);

    const nowMs = Date.UTC(2026, 11, 21, 14, 0, 0);

    let browserCalls = 0;

    const renderedText = longText('Rendered pricing table:', 320);

    const result = await verifyExhibitUrl('https://example.com/spa-app', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true', MAX_DAILY_BROWSER_RUNS: '5' }),
      userId: 'u_browser',
      nowMs,
      fetchFn: async () =>
        new Response('<html><body><div id="root"></div></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      browser: {
        async renderText() {
          browserCalls += 1;

          return renderedText;
        },
      },
    });

    expect(browserCalls).toBe(1);
    expect(result.source).toBe('browser');
    expect(result.verificationStatus).toBe('VERIFIED');
    expect(result.excerptText).toContain('Rendered pricing table:');
  });

  it('enforces per-user 2/day browser limit and does not drain global budget when blocked', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUser(sqlite, 'u_limit');

    const db = createDb(d1);

    const nowMs = Date.UTC(2026, 11, 21, 15, 0, 0);

    const dateUtc = getUtcDateKey(new Date(nowMs));

    let browserCalls = 0;

    const makeDeps = () => ({
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true', MAX_DAILY_BROWSER_RUNS: '3' }),
      userId: 'u_limit',
      nowMs,
      fetchFn: async () =>
        new Response('<html><body>Loading...</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      browser: {
        async renderText() {
          browserCalls += 1;

          return longText('Browser text:', 250);
        },
      },
    });

    const r1 = await verifyExhibitUrl('https://example.com/spa-1', makeDeps());

    const r2 = await verifyExhibitUrl('https://example.com/spa-2', makeDeps());

    const r3 = await verifyExhibitUrl('https://example.com/spa-3', makeDeps());

    expect(r1.source).toBe('browser');
    expect(r2.source).toBe('browser');
    expect(r3.source).toBe('fetch');
    expect(r3.degradedReason).toMatch(/user/i);
    expect(browserCalls).toBe(2);

    const remainingGlobal = await tryConsumeDailyBudget(db, 'browser_run', 3, dateUtc);

    expect(remainingGlobal).toEqual({ allowed: true, used: 3, limit: 3 });
  });

  it('degrades cleanly to L1 when global budget is exhausted or ENABLE_BROWSER_RUN is false', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUser(sqlite, 'u_degrade');

    const db = createDb(d1);

    const nowMs = Date.UTC(2026, 11, 21, 16, 0, 0);

    const dateUtc = getUtcDateKey(new Date(nowMs));

    await tryConsumeDailyBudget(db, 'browser_run', 1, dateUtc);

    let browserCalls = 0;

    const exhaustedResult = await verifyExhibitUrl('https://example.com/spa-exhausted', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'true', MAX_DAILY_BROWSER_RUNS: '1' }),
      userId: 'u_degrade',
      nowMs,
      fetchFn: async () =>
        new Response('<html><body>Short shell body</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      browser: {
        async renderText() {
          browserCalls += 1;

          return longText('Should not run', 250);
        },
      },
    });

    expect(browserCalls).toBe(0);
    expect(exhaustedResult.source).toBe('fetch');
    expect(exhaustedResult.verificationStatus).toBe('VERIFIED');
    expect(exhaustedResult.degradedReason).toMatch(/budget/i);

    const flagOffResult = await verifyExhibitUrl('https://example.com/spa-flag-off', {
      db,
      env: makeEnv(d1, { ENABLE_BROWSER_RUN: 'false', MAX_DAILY_BROWSER_RUNS: '10' }),
      userId: 'u_degrade',
      nowMs,
      fetchFn: async () =>
        new Response('<html><body>Short shell body</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
      browser: {
        async renderText() {
          browserCalls += 1;

          return longText('Should not run', 250);
        },
      },
    });

    expect(browserCalls).toBe(0);
    expect(flagOffResult.source).toBe('fetch');
    expect(flagOffResult.verificationStatus).toBe('VERIFIED');
  });

  it('caps R2 snapshot JSON strictly at 32768 bytes with valid UTF-8 JSON', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const { bucket, stored } = createFakeBucket();

    const multibytePayload = '🔥'.repeat(12_000);

    const result = await verifyExhibitUrl('https://example.com/large-unicode', {
      db,
      bucket,
      env: makeEnv(d1),
      caseId: 'case_1',
      exhibitId: 'exh_1',
      fetchFn: async () =>
        new Response(`<html><body><p>${multibytePayload}</p></body></html>`, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        }),
    });

    expect(result.r2SnapshotKey).toMatch(/^exhibits\/case_1\/exh_1\/[0-9a-f]{64}\.json$/);

    const bytes = stored.get(result.r2SnapshotKey!);

    expect(bytes).toBeDefined();
    expect(bytes!.byteLength).toBeLessThanOrEqual(32_768);

    const decoded = JSON.parse(new TextDecoder().decode(bytes!)) as {
      excerpt: string;
      truncated: boolean;
      snapshotSha256: string;
    };

    expect(decoded.snapshotSha256).toBe(result.snapshotSha256);
    expect(typeof decoded.truncated).toBe('boolean');
    expect(decoded.excerpt.length).toBeGreaterThan(0);
  });
});
