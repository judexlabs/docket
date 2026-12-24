import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { CaseExportSchema, type CaseExport } from '../packages/protocol/dist/index.js';
import { isSubstantiveExportDiff, syncArchive } from './sync-archive.mjs';

const VALID_SHA256 = '295008c065095a08b0287779988bc8d460c041d0ebbf2b1652e0324373860d35';

function makeExport(overrides: Partial<CaseExport> & { slug: string }) {
  return CaseExportSchema.parse({
    schemaVersion: '1.1.0',
    license: 'CC-BY-SA-4.0',
    attributionNote: 'Original case structure and analysis are licensed under CC BY-SA 4.0.',
    id: `case_${overrides.slug}`,
    title: `Case ${overrides.slug}`,
    oneLiner: 'Structured validation case for weekly community archive sync.',
    targetPersona: 'Independent developers',
    category: 'devtools',
    lifecycleState: 'VIABLE',
    qualityTier: 'EVIDENCED',
    createdAt: '2026-03-15T12:00:00.000Z',
    updatedAt: '2026-03-16T09:30:00.000Z',
    editedAt: null,
    dismissReason: null,
    voteScore: 2,
    scores: {
      evidenceStrength: 64,
      marketSignal: 68,
      executionMoat: 42,
      survivalRisk: 58,
      composite: 61,
      heatScore: 142.199181,
    },
    exhibits: [],
    challenges: [],
    evaluations: [],
    precedents: [],
    ...overrides,
  });
}

function makeVerifiedExhibit(id = 'exh_001') {
  return {
    id,
    signalType: 'USER_COMPLAINT' as const,
    sourceUrl: 'https://github.com/example/repo/issues/42',
    excerptText: 'Teams spend 4+ hours every Monday manually reconciling exports.',
    snapshotSha256: VALID_SHA256,
    httpStatus: 200,
    verificationStatus: 'VERIFIED' as const,
    excerptMatchStatus: 'EXACT' as const,
    capturedAt: '2026-03-15T12:05:00.000Z',
    verifiedAt: '2026-03-15T12:06:00.000Z',
  };
}

function makeEvaluation(id = 'eval_001') {
  return {
    id,
    panelRole: 'INTAKE_TRIAGE' as const,
    verdict: 'FATAL_KILL' as const,
    summary: 'Insufficient market pull and high switching friction.',
    scores: {
      evidenceStrength: 40,
      marketSignal: 35,
      executionMoat: 30,
      survivalRisk: 80,
      composite: 38,
    },
    killCriteria: [
      {
        code: 'KC_NO_DEMAND',
        severity: 'CRITICAL' as const,
        statement: 'No recurring willingness to pay.',
        status: 'CONFIRMED_FATAL' as const,
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT' as const,
        claim: 'Zero confirmed customer demand.',
        linkedExhibitIds: ['exh_001'],
      },
    ],
    createdAt: '2026-03-16T09:30:00.000Z',
  };
}

function makeChallenge(id = 'chl_001') {
  return {
    id,
    basis: 'HYPOTHESIS' as const,
    riskCode: 'DISTRIBUTION_WALL',
    severity: 'HIGH' as const,
    rationale: 'Incumbent tools already bundle this feature for free.',
    linkedExhibitIds: [],
    status: 'OPEN' as const,
    createdAt: '2026-03-15T18:10:00.000Z',
  };
}

function makeVerifiedPrecedent(id = 'prec_001') {
  return {
    id,
    name: 'Precedent Tool',
    repoUrl: 'https://github.com/example/precedent-tool',
    outcome: 'SHIPPED_ACTIVE' as const,
    summary: 'Shipped and actively maintained by independent team.',
    verificationStatus: 'VERIFIED' as const,
    createdAt: '2026-04-01T10:00:00.000Z',
  };
}

function createFakeFetch(responder: (url: string, body: unknown) => Response) {
  const fetchImpl: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    return responder(url, body);
  };

  return fetchImpl;
}

function buildArchiveFetch(opts: {
  pages: Array<{
    items: Array<{ slug: string; lifecycleState: string }>;
    nextCursor: string | null;
  }>;
  exportsBySlug: Record<string, CaseExport | 404 | 500>;
}) {
  return createFakeFetch((url, body) => {
    if (url.endsWith('/api/rpc/cases/list')) {
      const rpcBody = (body && typeof body === 'object' ? body : {}) as {
        json?: { cursor?: string };
      };

      const cursor = rpcBody.json?.cursor ?? null;
      const pageIndex = cursor === null ? 0 : Number(cursor);
      const page = opts.pages[pageIndex] ?? { items: [], nextCursor: null };

      return new Response(JSON.stringify({ json: page }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    const match = /\/cases\/([^/]+)\/export\.json$/.exec(url);

    if (match) {
      const slug = decodeURIComponent(match[1] ?? '');
      const entry = opts.exportsBySlug[slug];

      if (entry === undefined || entry === 404) {
        return new Response(JSON.stringify({ message: 'Case not found.' }), {
          status: 404,
          headers: { 'content-type': 'application/json' },
        });
      }

      if (entry === 500) {
        return new Response(JSON.stringify({ message: 'Internal server error.' }), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        });
      }

      return new Response(JSON.stringify(entry), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404 });
  });
}

describe('syncArchive', () => {
  const tempDirs: string[] = [];

  async function makeArchiveDir() {
    const dir = await mkdtemp(join(tmpdir(), 'docket-archive-test-'));

    tempDirs.push(dir);

    return dir;
  }

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it('archives eligible PRECEDENT, VIABLE, and DISMISSED cases across paginated list and skips empty self-dismissals', async () => {
    const archiveDir = await makeArchiveDir();

    const cases = [
      makeExport({
        slug: 'precedent-verified',
        lifecycleState: 'PRECEDENT',
        qualityTier: 'PRECEDENT_BACKED',
        precedents: [makeVerifiedPrecedent()],
      }),
      makeExport({
        slug: 'viable-evidenced',
        lifecycleState: 'VIABLE',
        qualityTier: 'EVIDENCED',
        exhibits: [makeVerifiedExhibit()],
      }),
      makeExport({
        slug: 'dismissed-evaluated',
        lifecycleState: 'DISMISSED',
        qualityTier: 'STRESS_TESTED',
        dismissReason: 'Killed after intake evaluation.',
        evaluations: [makeEvaluation()],
      }),
      makeExport({
        slug: 'dismissed-challenged',
        lifecycleState: 'DISMISSED',
        challenges: [makeChallenge()],
      }),
      makeExport({
        slug: 'dismissed-exhibited',
        lifecycleState: 'DISMISSED',
        exhibits: [makeVerifiedExhibit()],
      }),
      makeExport({
        slug: 'empty-self-dismissed',
        lifecycleState: 'DISMISSED',
        qualityTier: 'UNVERIFIED',
        dismissReason: 'Changed my mind.',
      }),
      makeExport({
        slug: 'unverified-viable',
        lifecycleState: 'VIABLE',
        qualityTier: 'UNVERIFIED',
        exhibits: [{ ...makeVerifiedExhibit(), verificationStatus: 'UNVERIFIED' }],
      }),
      makeExport({
        slug: 'unverified-precedent',
        lifecycleState: 'PRECEDENT',
        precedents: [{ ...makeVerifiedPrecedent(), verificationStatus: 'PENDING' }],
      }),
    ];

    const exportsBySlug = Object.fromEntries(cases.map((entry) => [entry.slug, entry]));

    const fetchImpl = buildArchiveFetch({
      pages: [
        {
          items: [
            { slug: 'precedent-verified', lifecycleState: 'PRECEDENT' },
            { slug: 'viable-evidenced', lifecycleState: 'VIABLE' },
            { slug: 'empty-self-dismissed', lifecycleState: 'DISMISSED' },
            { slug: 'challenged-skipped', lifecycleState: 'CHALLENGED' },
          ],
          nextCursor: '1',
        },
        {
          items: [
            { slug: 'dismissed-evaluated', lifecycleState: 'DISMISSED' },
            { slug: 'dismissed-challenged', lifecycleState: 'DISMISSED' },
            { slug: 'dismissed-exhibited', lifecycleState: 'DISMISSED' },
            { slug: 'unverified-viable', lifecycleState: 'VIABLE' },
            { slug: 'unverified-precedent', lifecycleState: 'PRECEDENT' },
          ],
          nextCursor: null,
        },
      ],
      exportsBySlug,
    });

    const result = await syncArchive({
      apiUrl: 'https://docket.judexlabs.com',
      archiveDir,
      fetchImpl,
      dryRun: false,
    });

    expect({
      added: [...result.added].sort(),
      updated: result.updated,
      removed: result.removed,
      unchanged: result.unchanged,
    }).toEqual({
      added: [
        '2026/dismissed-challenged.json',
        '2026/dismissed-evaluated.json',
        '2026/dismissed-exhibited.json',
        '2026/precedent-verified.json',
        '2026/viable-evidenced.json',
      ],
      updated: [],
      removed: [],
      unchanged: [],
    });

    for (const relPath of result.added) {
      const parsed = CaseExportSchema.parse(
        JSON.parse(await readFile(join(archiveDir, relPath), 'utf8')),
      );

      expect(parsed.license).toBe('CC-BY-SA-4.0');
    }

    expect(existsSync(join(archiveDir, '2026/empty-self-dismissed.json'))).toBe(false);
    expect(existsSync(join(archiveDir, '2026/unverified-viable.json'))).toBe(false);
    expect(existsSync(join(archiveDir, '2026/unverified-precedent.json'))).toBe(false);
    expect(existsSync(join(archiveDir, '2026/challenged-skipped.json'))).toBe(false);
  });

  it('ignores voteScore, heatScore, and updatedAt churn and updates only on substantive diffs', async () => {
    const archiveDir = await makeArchiveDir();

    const initial = makeExport({
      slug: 'viable-stable',
      lifecycleState: 'VIABLE',
      exhibits: [makeVerifiedExhibit()],
    });

    await mkdir(join(archiveDir, '2026'), { recursive: true });

    const sentinelFormatting = `${JSON.stringify(initial, null, 2)}   \n`;

    await writeFile(join(archiveDir, '2026/viable-stable.json'), sentinelFormatting, 'utf8');

    const volatileOnlyUpdate: CaseExport = {
      ...initial,
      voteScore: initial.voteScore + 25,
      updatedAt: '2026-04-10T00:00:00.000Z',
      scores: {
        ...initial.scores,
        heatScore: 999.123456,
      },
    };

    expect(isSubstantiveExportDiff(initial, volatileOnlyUpdate)).toBe(false);

    expect(
      isSubstantiveExportDiff(initial, {
        ...volatileOnlyUpdate,
        title: 'Updated substantive title',
      }),
    ).toBe(true);

    const unchangedResult = await syncArchive({
      apiUrl: 'https://docket.judexlabs.com',
      archiveDir,
      fetchImpl: buildArchiveFetch({
        pages: [{ items: [{ slug: initial.slug, lifecycleState: 'VIABLE' }], nextCursor: null }],
        exportsBySlug: { [initial.slug]: volatileOnlyUpdate },
      }),
      dryRun: false,
    });

    expect(unchangedResult).toEqual({
      added: [],
      updated: [],
      removed: [],
      unchanged: ['2026/viable-stable.json'],
    });

    const afterRaw = await readFile(join(archiveDir, '2026/viable-stable.json'), 'utf8');

    expect(afterRaw).toBe(sentinelFormatting);

    const substantiveUpdate: CaseExport = {
      ...volatileOnlyUpdate,
      title: 'Updated substantive title',
    };

    const updatedResult = await syncArchive({
      apiUrl: 'https://docket.judexlabs.com',
      archiveDir,
      fetchImpl: buildArchiveFetch({
        pages: [{ items: [{ slug: initial.slug, lifecycleState: 'VIABLE' }], nextCursor: null }],
        exportsBySlug: { [initial.slug]: substantiveUpdate },
      }),
      dryRun: false,
    });

    expect(updatedResult.updated).toEqual(['2026/viable-stable.json']);

    const rewritten = CaseExportSchema.parse(
      JSON.parse(await readFile(join(archiveDir, '2026/viable-stable.json'), 'utf8')),
    );

    expect(rewritten.title).toBe('Updated substantive title');
  });

  it('removes archived files on 404 while preserving the canonical sample-case fixture and failing closed on 500', async () => {
    const archiveDir = await makeArchiveDir();

    const takenDown = makeExport({
      slug: 'removed-case',
      lifecycleState: 'VIABLE',
      exhibits: [makeVerifiedExhibit()],
    });

    await mkdir(join(archiveDir, '2026'), { recursive: true });

    await writeFile(
      join(archiveDir, '2026/removed-case.json'),
      JSON.stringify(takenDown, null, 2),
      'utf8',
    );

    const canonicalSampleRaw = await readFile(
      resolve(import.meta.dirname, '../cases/2026/sample-case.json'),
      'utf8',
    );

    await writeFile(join(archiveDir, '2026/sample-case.json'), canonicalSampleRaw, 'utf8');

    const result = await syncArchive({
      apiUrl: 'https://docket.judexlabs.com',
      archiveDir,
      fetchImpl: buildArchiveFetch({
        pages: [{ items: [], nextCursor: null }],
        exportsBySlug: {
          'removed-case': 404,
        },
      }),
      dryRun: false,
    });

    expect(result.removed).toEqual(['2026/removed-case.json']);
    expect(existsSync(join(archiveDir, '2026/removed-case.json'))).toBe(false);
    expect(existsSync(join(archiveDir, '2026/sample-case.json'))).toBe(true);

    await writeFile(
      join(archiveDir, '2026/server-error-case.json'),
      JSON.stringify(makeExport({ slug: 'server-error-case' }), null, 2),
      'utf8',
    );

    await expect(
      syncArchive({
        apiUrl: 'https://docket.judexlabs.com',
        archiveDir,
        fetchImpl: buildArchiveFetch({
          pages: [{ items: [], nextCursor: null }],
          exportsBySlug: {
            'server-error-case': 500,
          },
        }),
        dryRun: false,
      }),
    ).rejects.toThrow('HTTP 500');

    expect(existsSync(join(archiveDir, '2026/server-error-case.json'))).toBe(true);
  });

  it('rejects path-traversal slugs and respects dryRun', async () => {
    const archiveDir = await makeArchiveDir();

    const traversalExport = makeExport({
      slug: '../escape-attempt',
      lifecycleState: 'VIABLE',
      exhibits: [makeVerifiedExhibit()],
    });

    await expect(
      syncArchive({
        apiUrl: 'https://docket.judexlabs.com',
        archiveDir,
        fetchImpl: buildArchiveFetch({
          pages: [
            { items: [{ slug: '../escape-attempt', lifecycleState: 'VIABLE' }], nextCursor: null },
          ],
          exportsBySlug: { '../escape-attempt': traversalExport },
        }),
        dryRun: false,
      }),
    ).rejects.toThrow();

    const viableCase = makeExport({
      slug: 'dry-run-case',
      lifecycleState: 'VIABLE',
      exhibits: [makeVerifiedExhibit()],
    });

    const dryResult = await syncArchive({
      apiUrl: 'https://docket.judexlabs.com',
      archiveDir,
      fetchImpl: buildArchiveFetch({
        pages: [{ items: [{ slug: 'dry-run-case', lifecycleState: 'VIABLE' }], nextCursor: null }],
        exportsBySlug: { 'dry-run-case': viableCase },
      }),
      dryRun: true,
    });

    expect(dryResult.added).toEqual(['2026/dry-run-case.json']);
    expect(existsSync(join(archiveDir, '2026/dry-run-case.json'))).toBe(false);
  });
});
