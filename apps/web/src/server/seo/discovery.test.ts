// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { cases, user } from '../../db/schema.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import {
  handleFeedRequest,
  handleLlmsTxtRequest,
  handleRobotsRequest,
  handleSitemapRequest,
} from './discovery.ts';

const BASE_TIME = 1_766_500_000_000;

function createTestEnv(override?: Partial<DocketEnv>) {
  const { d1, sqlite } = createTestD1();

  return {
    sqlite,
    db: createDb(d1),
    env: {
      DB: d1,
      BETTER_AUTH_SECRET: 'test-discovery-secret-0123456789abcdef01234567',
      BETTER_AUTH_URL: 'https://docket.judexlabs.com',
      ENABLE_SIGNUPS: 'true',
      MAINTENANCE_READ_ONLY: 'false',
      ...override,
    } satisfies DocketEnv,
  };
}

async function seedAuthor(db: ReturnType<typeof createDb>) {
  await db.insert(user).values({
    id: 'user-disc-1',
    name: 'Discovery Author',
    email: 'discovery@example.test',
    emailVerified: true,
    handle: 'discoveryauthor',
    reputationScore: 10,
    role: 'user',
    banned: false,
    createdAt: new Date(BASE_TIME),
    updatedAt: new Date(BASE_TIME),
  });
}

describe('discovery endpoints', () => {
  it('sitemap.xml lists public non-hidden cases up to 1000 and excludes hidden and deleted cases', async () => {
    const { env, db, sqlite } = createTestEnv();

    await seedAuthor(db);

    const insertStmt = sqlite.prepare(`
      INSERT INTO cases (
        id, slug, author_id, title, one_liner, target_persona, category,
        body_json, body_text, lifecycle_state, quality_tier,
        score_composite, score_evidence, score_market, score_moat, score_risk,
        heat_score, exhibit_count, verified_exhibit_count, challenge_count,
        comment_count, precedent_count, vote_score,
        hidden_at, deleted_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < 1005; i += 1) {
      const padded = String(i).padStart(4, '0');

      insertStmt.run(
        `case-${padded}`,
        `public-case-${padded}`,
        'user-disc-1',
        `Public Case ${padded}`,
        'One liner summary for discovery sitemap test.',
        'Builders',
        'devtools',
        '{"type":"doc","content":[]}',
        'Body text',
        'FILED',
        'UNVERIFIED',
        50,
        50,
        50,
        50,
        50,
        i,
        0,
        0,
        0,
        0,
        0,
        0,
        null,
        null,
        BASE_TIME + i,
        BASE_TIME + i,
      );
    }

    insertStmt.run(
      'case-hidden',
      'hidden-secret-case',
      'user-disc-1',
      'Hidden Case',
      'Must not appear in sitemap.',
      'Builders',
      'devtools',
      '{"type":"doc","content":[]}',
      'Body text',
      'FILED',
      'UNVERIFIED',
      50,
      50,
      50,
      50,
      50,
      9999,
      0,
      0,
      0,
      0,
      0,
      0,
      BASE_TIME + 50_000,
      null,
      BASE_TIME + 50_000,
      BASE_TIME + 50_000,
    );

    insertStmt.run(
      'case-deleted',
      'deleted-gone-case',
      'user-disc-1',
      'Deleted Case',
      'Must not appear in sitemap.',
      'Builders',
      'devtools',
      '{"type":"doc","content":[]}',
      'Body text',
      'DISMISSED',
      'UNVERIFIED',
      10,
      10,
      10,
      10,
      90,
      9999,
      0,
      0,
      0,
      0,
      0,
      0,
      null,
      BASE_TIME + 50_000,
      BASE_TIME + 50_000,
      BASE_TIME + 50_000,
    );

    const response = await handleSitemapRequest(env);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/xml');
    expect(response.headers.get('cache-control')).toBe('public, s-maxage=3600');

    const xml = await response.text();

    expect(xml).toContain(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    );
    expect(xml).toContain('<loc>https://docket.judexlabs.com/</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/how-it-works</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/zh-cn/how-it-works</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/guidelines</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/zh-cn/guidelines</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/agents</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/zh-cn/agents</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/terms</loc>');
    expect(xml).toContain('<loc>https://docket.judexlabs.com/zh-cn/terms</loc>');
    expect(xml).not.toContain('hidden-secret-case');
    expect(xml).not.toContain('deleted-gone-case');

    const caseMatches = xml.match(/https:\/\/docket\.judexlabs\.com\/cases\/public-case-\d{4}/g);

    expect(caseMatches).toHaveLength(1000);
    expect(xml).toContain('public-case-1004');
    expect(xml).not.toContain('public-case-0000');
  });

  it('robots.txt disallows /api/, /settings/, /mod and links sitemap', async () => {
    const { env } = createTestEnv();

    const response = handleRobotsRequest(env);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');

    const body = await response.text();

    expect(body).toContain('User-agent: *');
    expect(body).toContain('Disallow: /api/');
    expect(body).toContain('Disallow: /settings/');
    expect(body).toContain('Disallow: /mod');
    expect(body).toContain('Allow: /api/og/');
    expect(body).toContain('Sitemap: https://docket.judexlabs.com/sitemap.xml');
  });

  it('llms.txt lists Kill Log, /api/mcp, and export routes', async () => {
    const { env } = createTestEnv();

    const response = handleLlmsTxtRequest(env);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/plain');

    const body = await response.text();

    expect(body).toContain('Kill Log');
    expect(body).toContain('https://docket.judexlabs.com/how-it-works');
    expect(body).toContain('https://docket.judexlabs.com/zh-cn/how-it-works');
    expect(body).toContain('https://docket.judexlabs.com/guidelines');
    expect(body).toContain('https://docket.judexlabs.com/agents');
    expect(body).toContain('https://docket.judexlabs.com/terms');
    expect(body).toContain('https://judexlabs.com/privacy/docket');
    expect(body).toContain('https://docket.judexlabs.com/?sort=kill_log');
    expect(body).toContain('/api/mcp');
    expect(body).toContain('mcp:write');
    expect(body).toContain('cases:write');
    expect(body).toContain('/cases/<slug>/export.json');
    expect(body).toContain('/cases/<slug>/export.md');
    expect(body).toContain('/api/og/<slug>.png');
    expect(body).toContain('CC BY-SA 4.0');
  });

  it('feed.xml outputs valid escaped Atom XML filtered by view and category', async () => {
    const { env, db } = createTestEnv();

    await seedAuthor(db);

    await db.insert(cases).values([
      {
        id: 'case-kill-devtools',
        slug: 'killed-devtools-xml',
        authorId: 'user-disc-1',
        title: 'AI <CLI> & "Prompt" \'Router\'',
        oneLiner: 'Fails when vendor ships native flags & breaks CI <pipelines>.',
        targetPersona: 'CLI developers',
        category: 'devtools',
        bodyJson: '{"type":"doc","content":[]}',
        bodyText: 'Body',
        lifecycleState: 'DISMISSED',
        qualityTier: 'STRESS_TESTED',
        scoreComposite: 28,
        scoreEvidence: 70,
        scoreMarket: 30,
        scoreMoat: 15,
        scoreRisk: 88,
        heatScore: 20,
        dismissReason: 'Upstream vendor <bundled> it & killed standalone margin.',
        createdAt: BASE_TIME + 1000,
        updatedAt: BASE_TIME + 4000,
      },
      {
        id: 'case-kill-data',
        slug: 'killed-data-case',
        authorId: 'user-disc-1',
        title: 'Killed Data Warehouse Tool',
        oneLiner: 'Killed in data category.',
        targetPersona: 'Data engineers',
        category: 'data',
        bodyJson: '{"type":"doc","content":[]}',
        bodyText: 'Body',
        lifecycleState: 'DISMISSED',
        qualityTier: 'EVIDENCED',
        scoreComposite: 32,
        scoreEvidence: 60,
        scoreMarket: 40,
        scoreMoat: 20,
        scoreRisk: 80,
        heatScore: 15,
        dismissReason: 'Commoditized by warehouse vendors.',
        createdAt: BASE_TIME + 2000,
        updatedAt: BASE_TIME + 5000,
      },
      {
        id: 'case-viable-devtools',
        slug: 'viable-devtools-case',
        authorId: 'user-disc-1',
        title: 'Viable Devtools Case',
        oneLiner: 'Still alive.',
        targetPersona: 'Devops',
        category: 'devtools',
        bodyJson: '{"type":"doc","content":[]}',
        bodyText: 'Body',
        lifecycleState: 'VIABLE',
        qualityTier: 'EVIDENCED',
        scoreComposite: 78,
        scoreEvidence: 80,
        scoreMarket: 75,
        scoreMoat: 70,
        scoreRisk: 25,
        heatScore: 50,
        createdAt: BASE_TIME + 3000,
        updatedAt: BASE_TIME + 6000,
      },
      {
        id: 'case-hidden-kill',
        slug: 'hidden-kill-case',
        authorId: 'user-disc-1',
        title: 'Hidden Killed Case',
        oneLiner: 'Must never appear.',
        targetPersona: 'Nobody',
        category: 'devtools',
        bodyJson: '{"type":"doc","content":[]}',
        bodyText: 'Body',
        lifecycleState: 'DISMISSED',
        qualityTier: 'UNVERIFIED',
        scoreComposite: 10,
        scoreEvidence: 10,
        scoreMarket: 10,
        scoreMoat: 10,
        scoreRisk: 90,
        heatScore: 100,
        hiddenAt: BASE_TIME + 7000,
        createdAt: BASE_TIME + 3500,
        updatedAt: BASE_TIME + 7000,
      },
    ]);

    const killRes = await handleFeedRequest(
      new Request('https://docket.judexlabs.com/feed.xml?view=kill_log&category=devtools'),
      env,
    );

    expect(killRes.status).toBe(200);
    expect(killRes.headers.get('content-type')).toContain('application/atom+xml');

    expect(killRes.headers.get('cache-control')).toBe(
      'public, s-maxage=300, stale-while-revalidate=600',
    );

    const xml = await killRes.text();

    expect(xml).toContain('<feed xmlns="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('killed-devtools-xml');
    expect(xml).toContain('AI &lt;CLI&gt; &amp; &quot;Prompt&quot; &apos;Router&apos;');

    expect(xml).toContain(
      'Fails when vendor ships native flags &amp; breaks CI &lt;pipelines&gt;.',
    );

    expect(xml).toContain('Upstream vendor &lt;bundled&gt; it &amp; killed standalone margin.');
    expect(xml).not.toContain('killed-data-case');
    expect(xml).not.toContain('viable-devtools-case');
    expect(xml).not.toContain('hidden-kill-case');
    expect(xml).not.toContain('<CLI>');

    const topRes = await handleFeedRequest(
      new Request('https://docket.judexlabs.com/feed.xml?view=top'),
      env,
    );

    const topXml = await topRes.text();

    expect(topXml).toContain('viable-devtools-case');
    expect(topXml).not.toContain('killed-devtools-xml');
    expect(topXml).not.toContain('hidden-kill-case');
  });
});
