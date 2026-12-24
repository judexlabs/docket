// @vitest-environment node
import type { R2Bucket } from '@cloudflare/workers-types';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { cases, user } from '../../db/schema.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { handleOgImageRequest, renderCaseOgSvg, resetOgCaches } from './og-image.ts';

const BASE_TIME = 1_766_500_000_000;

const FAKE_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function createFakeR2Bucket(entries: Record<string, Uint8Array>) {
  const getCalls: string[] = [];

  const bucket = {
    async get(key: string) {
      getCalls.push(key);

      const bytes = entries[key];

      if (!bytes) {
        return null;
      }

      return {
        async arrayBuffer() {
          return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        },
      };
    },
  } as unknown as R2Bucket;

  return { bucket, getCalls };
}

function createTestEnv(bucket?: R2Bucket) {
  const { d1 } = createTestD1();

  return {
    db: createDb(d1),
    env: {
      DB: d1,
      EXHIBITS_BUCKET: bucket,
      BETTER_AUTH_SECRET: 'test-og-secret-0123456789abcdef0123456789abc',
      BETTER_AUTH_URL: 'https://docket.judexlabs.com',
      ENABLE_SIGNUPS: 'true',
      MAINTENANCE_READ_ONLY: 'false',
    } satisfies DocketEnv,
  };
}

async function seedOgFixtures(db: ReturnType<typeof createDb>) {
  await db.insert(user).values({
    id: 'user-og-1',
    name: 'OG Author',
    email: 'og@example.test',
    emailVerified: true,
    handle: 'ogauthor',
    reputationScore: 5,
    role: 'user',
    banned: false,
    createdAt: new Date(BASE_TIME),
    updatedAt: new Date(BASE_TIME),
  });

  await db.insert(cases).values([
    {
      id: 'case-og-public',
      slug: 'cjk-evidence-card',
      authorId: 'user-og-1',
      title: '面向开发者的 <CI> & 证据审计台',
      oneLiner: 'Automated falsification for "risky" ideas & teams.',
      targetPersona: 'Independent developers',
      category: 'devtools',
      bodyJson: '{"type":"doc","content":[]}',
      bodyText: 'Body',
      lifecycleState: 'DISMISSED',
      qualityTier: 'STRESS_TESTED',
      scoreComposite: 41,
      scoreEvidence: 82,
      scoreMarket: 38,
      scoreMoat: 24,
      scoreRisk: 79,
      heatScore: 12,
      verifiedExhibitCount: 4,
      challengeCount: 2,
      dismissReason: 'Incumbent ships it natively.',
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME + 1000,
    },
    {
      id: 'case-og-hidden',
      slug: 'hidden-og-case',
      authorId: 'user-og-1',
      title: 'Hidden OG Case',
      oneLiner: 'Never exposed.',
      targetPersona: 'Nobody',
      category: 'devtools',
      bodyJson: '{"type":"doc","content":[]}',
      bodyText: 'Body',
      lifecycleState: 'FILED',
      qualityTier: 'UNVERIFIED',
      scoreComposite: 50,
      scoreEvidence: 50,
      scoreMarket: 50,
      scoreMoat: 50,
      scoreRisk: 50,
      heatScore: 1,
      hiddenAt: BASE_TIME + 2000,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME + 2000,
    },
  ]);
}

describe('OG image card generator and handler', () => {
  beforeEach(() => {
    resetOgCaches();
  });

  it('renderCaseOgSvg escapes XML entities and includes lifecycle stamp, scores, exhibit count, and CJK title', () => {
    const svg = renderCaseOgSvg({
      slug: 'cjk-evidence-card',
      title: '面向开发者的 <CI> & "审计台"',
      oneLiner: "One-liner with <script> & 'quotes'",
      category: 'devtools',
      lifecycleState: 'CHALLENGED',
      qualityTier: 'STRESS_TESTED',
      scoreComposite: 68,
      scoreRisk: 47,
      verifiedExhibitCount: 5,
    });

    expect(svg).toContain('<svg');
    expect(svg).toContain('width="1200"');
    expect(svg).toContain('height="630"');
    expect(svg).toContain('面向开发者的');
    expect(svg).toContain('&lt;CI&gt; &amp; &quot;审计台&quot;');
    expect(svg).toContain('&lt;script&gt; &amp; &apos;quotes&apos;');
    expect(svg).not.toContain('<script>');
    expect(svg).not.toContain('<foreignObject');
    expect(svg).toContain('CHALLENGED');
    expect(svg).toContain('68');
    expect(svg).toContain('47');
    expect(svg).toContain('5');
  });

  it('returns 404 for non-.png paths, invalid slugs, missing cases, and hidden cases', async () => {
    const { env, db } = createTestEnv();

    await seedOgFixtures(db);

    for (const bad of [
      'cjk-evidence-card',
      'cjk-evidence-card.svg',
      '.png',
      '../secret.png',
      'nested/path.png',
      'missing-case.png',
      'hidden-og-case.png',
    ]) {
      const response = await handleOgImageRequest(bad, env);

      expect(response.status).toBe(404);
    }
  });

  it('loads R2 assets/fonts/*.ttf once into isolate cache and returns PNG with s-maxage=3600', async () => {
    const fakeFont = new Uint8Array([0x00, 0x01, 0x00, 0x00]);

    const { bucket, getCalls } = createFakeR2Bucket({
      'assets/fonts/Inter-Regular.ttf': fakeFont,
      'assets/fonts/Inter-Bold.ttf': fakeFont,
      'assets/fonts/JetBrainsMono-Regular.ttf': fakeFont,
      'assets/fonts/NotoSansSC-Regular.ttf': fakeFont,
    });

    const { env, db } = createTestEnv(bucket);

    await seedOgFixtures(db);

    const renderedSvgs: string[] = [];

    const renderedFontCounts: number[] = [];

    const opts = {
      async renderPng(svg: string, fontBuffers: Uint8Array[]) {
        renderedSvgs.push(svg);

        renderedFontCounts.push(fontBuffers.length);

        return FAKE_PNG_BYTES;
      },
    };

    const first = await handleOgImageRequest('cjk-evidence-card.png', env, opts);

    const second = await handleOgImageRequest('cjk-evidence-card.png', env, opts);

    expect(first.status).toBe(200);
    expect(first.headers.get('content-type')).toBe('image/png');
    expect(first.headers.get('cache-control')).toBe('public, s-maxage=3600');

    expect(new Uint8Array(await first.arrayBuffer())).toEqual(FAKE_PNG_BYTES);

    expect(second.status).toBe(200);
    expect(second.headers.get('content-type')).toBe('image/png');
    expect(renderedSvgs).toHaveLength(2);
    expect(renderedFontCounts).toEqual([4, 4]);

    expect(getCalls).toEqual([
      'assets/fonts/Inter-Regular.ttf',
      'assets/fonts/Inter-Bold.ttf',
      'assets/fonts/JetBrainsMono-Regular.ttf',
      'assets/fonts/NotoSansSC-Regular.ttf',
    ]);
  });

  it('does not poison isolate cache on partial R2 font load and caches once all 4 fonts exist', async () => {
    const fakeFont = new Uint8Array([0x00, 0x01, 0x00, 0x00]);

    const entries: Record<string, Uint8Array> = {
      'assets/fonts/Inter-Regular.ttf': fakeFont,
      'assets/fonts/Inter-Bold.ttf': fakeFont,
    };

    const { bucket, getCalls } = createFakeR2Bucket(entries);

    const { env, db } = createTestEnv(bucket);

    await seedOgFixtures(db);

    const renderedFontCounts: number[] = [];

    const opts = {
      async renderPng(_svg: string, fontBuffers: Uint8Array[]) {
        renderedFontCounts.push(fontBuffers.length);

        return FAKE_PNG_BYTES;
      },
    };

    const partialRes = await handleOgImageRequest('cjk-evidence-card.png', env, opts);

    expect(partialRes.status).toBe(200);
    expect(partialRes.headers.get('content-type')).toContain('image/svg+xml');
    expect(partialRes.headers.get('cache-control')).toBe('public, s-maxage=300');
    expect(renderedFontCounts).toEqual([]);
    expect(getCalls).toHaveLength(4);

    entries['assets/fonts/JetBrainsMono-Regular.ttf'] = fakeFont;
    entries['assets/fonts/NotoSansSC-Regular.ttf'] = fakeFont;

    const completeFirst = await handleOgImageRequest('cjk-evidence-card.png', env, opts);

    const completeSecond = await handleOgImageRequest('cjk-evidence-card.png', env, opts);

    expect(completeFirst.status).toBe(200);
    expect(completeFirst.headers.get('content-type')).toBe('image/png');
    expect(completeFirst.headers.get('cache-control')).toBe('public, s-maxage=3600');
    expect(completeSecond.status).toBe(200);
    expect(completeSecond.headers.get('content-type')).toBe('image/png');
    expect(renderedFontCounts).toEqual([4, 4]);
    expect(getCalls).toHaveLength(8);
  });

  it('degrades gracefully without 500 when R2 is unbound or empty', async () => {
    const emptyR2 = createFakeR2Bucket({});

    const unbound = createTestEnv(undefined);

    const empty = createTestEnv(emptyR2.bucket);

    await seedOgFixtures(unbound.db);

    await seedOgFixtures(empty.db);

    const resUnbound = await handleOgImageRequest('cjk-evidence-card.png', unbound.env);

    const resEmpty = await handleOgImageRequest('cjk-evidence-card.png', empty.env);

    expect(resUnbound.status).toBe(200);
    expect(resUnbound.headers.get('content-type')).toContain('image/svg+xml');
    expect(resUnbound.headers.get('cache-control')).toContain('public');

    const unboundSvg = await resUnbound.text();

    expect(unboundSvg).toContain('<svg');
    expect(unboundSvg).toContain('面向开发者的');

    expect(resEmpty.status).toBe(200);
    expect(resEmpty.headers.get('content-type')).toContain('image/svg+xml');
  });
});
