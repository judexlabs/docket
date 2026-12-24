// @vitest-environment node
import { CaseExportSchema } from '@judexlabs/docket-protocol';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { cases, challenges, evaluations, exhibits, precedents, user } from '../db/schema.ts';
import type { DocketEnv } from './env.ts';
import { handleCaseExportJson, handleCaseExportMarkdown } from './export-handlers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const BASE_TIME = 1_766_500_000_000;
const SHA256_SAMPLE = 'a'.repeat(64);

function createTestEnv() {
  const { d1 } = createTestD1();

  return {
    env: {
      DB: d1,
      BETTER_AUTH_SECRET: 'test-export-secret-0123456789abcdef0123456789',
      BETTER_AUTH_URL: 'http://127.0.0.1:0',
      ENABLE_SIGNUPS: 'true',
      MAINTENANCE_READ_ONLY: 'false',
    } satisfies DocketEnv,
    db: createDb(d1),
  };
}

async function seedAuthor(db: ReturnType<typeof createDb>) {
  await db.insert(user).values({
    id: 'user-export-1',
    name: 'Export Author',
    email: 'export@example.test',
    emailVerified: true,
    handle: 'exportauthor',
    reputationScore: 10,
    role: 'user',
    banned: false,
    createdAt: new Date(BASE_TIME),
    updatedAt: new Date(BASE_TIME),
  });
}

async function seedCaseWithChildren(
  db: ReturnType<typeof createDb>,
  opts: {
    id: string;
    slug: string;
    title: string;
    lifecycleState?: string;
    dismissReason?: string | null;
    hiddenAt?: number | null;
    deletedAt?: number | null;
  },
) {
  await db.insert(cases).values({
    id: opts.id,
    slug: opts.slug,
    authorId: 'user-export-1',
    title: opts.title,
    oneLiner: 'Automated invoice reconciliation tool for independent freight brokers.',
    targetPersona: 'Independent freight brokers',
    category: 'Logistics',
    bodyJson: JSON.stringify({ type: 'doc', content: [] }),
    bodyText: 'Detailed brief for freight broker reconciliation.',
    lifecycleState: opts.lifecycleState ?? 'CHALLENGED',
    qualityTier: 'STRESS_TESTED',
    scoreComposite: 64,
    scoreEvidence: 72,
    scoreMarket: 68,
    scoreMoat: 51,
    scoreRisk: 42,
    heatScore: 12.5,
    exhibitCount: 1,
    verifiedExhibitCount: 1,
    challengeCount: 1,
    commentCount: 0,
    precedentCount: 2,
    voteScore: 5,
    dismissReason: opts.dismissReason ?? null,
    hiddenAt: opts.hiddenAt ?? null,
    hiddenReason: opts.hiddenAt ? 'Moderation hide' : null,
    deletedAt: opts.deletedAt ?? null,
    editedAt: BASE_TIME + 1000,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME + 2000,
  });

  await db.insert(exhibits).values({
    id: `ex-${opts.id}`,
    caseId: opts.id,
    authorId: 'user-export-1',
    signalType: 'USER_COMPLAINT',
    sourceUrl: 'https://example.com/threads/freight-billing',
    excerptText: 'Brokers lose 6 hours weekly matching carrier BOLs to QuickBooks.',
    snapshotSha256: SHA256_SAMPLE,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    capturedAt: BASE_TIME + 500,
    verifiedAt: BASE_TIME + 600,
    createdAt: BASE_TIME + 500,
  });

  await db.insert(challenges).values({
    id: `ch-${opts.id}`,
    caseId: opts.id,
    authorId: 'user-export-1',
    basis: 'EVIDENCE',
    riskCode: 'INCUMBENT_LOCKIN',
    severity: 'HIGH',
    rationale: 'TMS suites already bundle OCR carrier settlement add-ons.',
    linkedExhibitIdsJson: JSON.stringify([`ex-${opts.id}`]),
    status: 'OPEN',
    createdAt: BASE_TIME + 700,
  });

  await db.insert(evaluations).values({
    id: `ev-${opts.id}`,
    caseId: opts.id,
    panelRole: 'INTAKE_TRIAGE',
    modelId: 'test-model',
    verdict: 'CHALLENGED',
    scoresJson: JSON.stringify({
      evidenceStrength: 72,
      marketSignal: 68,
      executionMoat: 51,
      survivalRisk: 42,
      composite: 64,
    }),
    killCriteriaJson: JSON.stringify([
      {
        code: 'KC-01',
        statement: 'Fails if TMS incumbents include free BOL OCR.',
        severity: 'HIGH',
        status: 'OPEN',
      },
    ]),
    evidenceLedgerJson: JSON.stringify([
      {
        claim: 'Manual BOL reconciliation costs 6 hours per week.',
        tier: 'VERIFIED_FACT',
        linkedExhibitIds: [`ex-${opts.id}`],
      },
    ]),
    summary: 'Strong pain point but incumbent bundling creates distribution friction.',
    openuiSpec: '{}',
    createdAt: BASE_TIME + 800,
  });

  await db.insert(precedents).values([
    {
      id: `pr-ver-${opts.id}`,
      caseId: opts.id,
      authorId: 'user-export-1',
      name: 'FreightLedger OSS',
      repoUrl: 'https://github.com/example/freightledger',
      liveUrl: 'https://freightledger.example.com',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Open-source freight reconciliation worker built for small brokers.',
      verificationStatus: 'VERIFIED',
      createdAt: BASE_TIME + 900,
    },
    {
      id: `pr-rej-${opts.id}`,
      caseId: opts.id,
      authorId: 'user-export-1',
      name: 'Spam Precedent',
      repoUrl: 'https://github.com/example/spam',
      liveUrl: null,
      outcome: 'IN_PROGRESS',
      summary: 'Should never appear in public export payloads.',
      verificationStatus: 'REJECTED',
      createdAt: BASE_TIME + 950,
    },
  ]);
}

describe('public dossier export handlers', () => {
  it('returns 200 JSON matching CaseExportSchema v1.1.0 and omits REJECTED precedents', async () => {
    const { env, db } = createTestEnv();

    await seedAuthor(db);

    await seedCaseWithChildren(db, {
      id: 'case-pub-1',
      slug: 'freight-bol-reconciler',
      title: 'Freight BOL Reconciler',
    });

    const response = await handleCaseExportJson('freight-bol-reconciler', env);

    expect(response.status).toBe(200);

    expect(response.headers.get('content-type')).toContain('application/json');

    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=300',
    );

    const json = await response.json();

    const parsed = CaseExportSchema.parse(json);

    expect(parsed.schemaVersion).toBe('1.1.0');
    expect(parsed.slug).toBe('freight-bol-reconciler');
    expect(parsed.exhibits).toHaveLength(1);
    expect(parsed.challenges).toHaveLength(1);
    expect(parsed.evaluations).toHaveLength(1);
    expect(parsed.precedents).toHaveLength(1);
    expect(parsed.precedents[0]?.name).toBe('FreightLedger OSS');
  });

  it('returns 200 Markdown with title, dismissReason, exhibits, challenges, and CC BY-SA 4.0 attribution', async () => {
    const { env, db } = createTestEnv();

    await seedAuthor(db);

    await seedCaseWithChildren(db, {
      id: 'case-dis-1',
      slug: 'dismissed-freight-case',
      title: 'Dismissed Freight Case',
      lifecycleState: 'DISMISSED',
      dismissReason: 'Incumbent TMS added zero-cost BOL matching.',
    });

    const response = await handleCaseExportMarkdown('dismissed-freight-case', env);

    expect(response.status).toBe(200);

    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');

    expect(response.headers.get('cache-control')).toBe(
      'public, s-maxage=60, stale-while-revalidate=300',
    );

    const markdown = await response.text();

    expect(markdown).toContain('# Dismissed Freight Case');
    expect(markdown).toContain('Incumbent TMS added zero-cost BOL matching.');
    expect(markdown).toContain('https://example.com/threads/freight-billing');
    expect(markdown).toContain('INCUMBENT_LOCKIN');
    expect(markdown).toContain('CC BY-SA 4.0');
    expect(markdown).not.toContain('Spam Precedent');
  });

  it('returns 404 on both endpoints for hidden, deleted, or missing slugs', async () => {
    const { env, db } = createTestEnv();

    await seedAuthor(db);

    await seedCaseWithChildren(db, {
      id: 'case-hidden-1',
      slug: 'hidden-case',
      title: 'Hidden Case',
      hiddenAt: BASE_TIME + 5000,
    });

    await seedCaseWithChildren(db, {
      id: 'case-deleted-1',
      slug: 'deleted-case',
      title: 'Deleted Case',
      deletedAt: BASE_TIME + 5000,
    });

    for (const slug of ['hidden-case', 'deleted-case', 'does-not-exist', '']) {
      const jsonRes = await handleCaseExportJson(slug, env);

      const mdRes = await handleCaseExportMarkdown(slug, env);

      expect(jsonRes.status).toBe(404);
      expect(mdRes.status).toBe(404);
    }
  });
});
