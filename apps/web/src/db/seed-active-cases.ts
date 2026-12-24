import { BASE_MS, DAY_MS, makeCase, makeComment, makeEval, sha } from './seed-helpers.ts';
import type { SeedData } from './seed-types.ts';

type SeedChallenge = SeedData['challenges'][number];

type SeedExhibit = SeedData['exhibits'][number];

export function buildActiveCases() {
  const ex1a: SeedExhibit = {
    id: 'exh_pg_001',
    caseId: 'case_pg_drift',
    authorId: 'usr_mira',
    signalType: 'OPEN_ISSUE',
    sourceUrl: 'https://github.com/example/postgres-ops/issues/118',
    excerptText:
      'Reviewers merged a destructive column rename because staging lacked realistic row counts and lock-timeout checks.',
    snapshotSha256: sha('a1b2c3d4'),
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 1000,
    verifiedAt: BASE_MS + 2000,
    createdAt: BASE_MS + 1000,
  };

  const ex1b: SeedExhibit = {
    id: 'exh_pg_002',
    caseId: 'case_pg_drift',
    authorId: 'usr_devon',
    signalType: 'COMPETITOR_PRICING',
    sourceUrl: 'https://docs.example.org/pricing/schema-checks',
    excerptText:
      'Managed migration gates start at $199/month per organization and bundle unnecessary hosting seats.',
    snapshotSha256: sha('b2c3d4e5'),
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 3000,
    verifiedAt: BASE_MS + 4000,
    createdAt: BASE_MS + 3000,
  };

  const ch1: SeedChallenge = {
    id: 'chl_pg_001',
    caseId: 'case_pg_drift',
    authorId: 'usr_soren',
    basis: 'EVIDENCE',
    riskCode: 'CI_LATENCY',
    severity: 'MEDIUM',
    rationale:
      'Spinning up full Postgres replicas inside pull-request hooks slows feedback beyond two minutes unless diff checks stay static.',
    linkedExhibitIdsJson: JSON.stringify([ex1a.id]),
    status: 'ADDRESSED',
    createdAt: BASE_MS + 8000,
  };

  const ev1 = makeEval({
    id: 'eval_pg_001',
    caseId: 'case_pg_drift',
    panelRole: 'INTAKE_TRIAGE',
    verdict: 'VIABLE',
    summary:
      'Static lock-safety analysis plus lightweight catalog diffs directly address cited migration outages below incumbent pricing.',
    scores: {
      evidenceStrength: 78,
      marketSignal: 74,
      executionMoat: 56,
      survivalRisk: 32,
      composite: 69,
    },
    killCriteria: [
      {
        code: 'KC_STATIC_COVERAGE',
        severity: 'MEDIUM',
        statement:
          'Static analysis must catch at least 8 of 10 historical table-rewrite PR patterns without running full restores.',
        status: 'ADDRESSED',
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT',
        claim: 'Teams ship destructive Postgres renames when lock checks are missing in CI.',
        linkedExhibitIds: [ex1a.id],
      },
      {
        tier: 'INFERENCE',
        claim: 'A focused PR bot undercuts $199/month suites if setup stays under ten minutes.',
        linkedExhibitIds: [ex1b.id],
      },
    ],
    createdAt: BASE_MS + 10_000,
  });

  const cm1 = [
    makeComment(
      'cmt_pg_001',
      'case_pg_drift',
      'usr_devon',
      'Start with Postgres AST parsing plus advisory lock linting before considering ephemeral branch databases.',
      BASE_MS + 12_000,
    ),
    makeComment(
      'cmt_pg_002',
      'case_pg_drift',
      'usr_mira',
      'Agreed. That keeps median PR checks under five seconds and resolves the CI latency objection.',
      BASE_MS + 14_000,
      'cmt_pg_001',
    ),
  ];

  const ex2: SeedExhibit = {
    id: 'exh_inv_001',
    caseId: 'case_inv_reconciler',
    authorId: 'usr_devon',
    signalType: 'USER_COMPLAINT',
    sourceUrl: 'https://github.com/example/example-accounting-cli/issues/42',
    excerptText:
      'Teams spend 4+ hours every Monday manually matching PDF vendor invoices against bank CSV exports because tools reject FX drift above 0.02.',
    snapshotSha256: '295008c065095a08b0287779988bc8d460c041d0ebbf2b1652e0324373860d35',
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 5 * DAY_MS,
    verifiedAt: BASE_MS + 5 * DAY_MS + 60_000,
    createdAt: BASE_MS + 5 * DAY_MS,
  };

  const ch2: SeedChallenge = {
    id: 'chl_inv_001',
    caseId: 'case_inv_reconciler',
    authorId: 'usr_mira',
    basis: 'EVIDENCE',
    riskCode: 'SWITCHING_FRICTION',
    severity: 'CRITICAL',
    rationale:
      'Solo consultants tied to bookkeeping suites rarely migrate solely for FX tolerance unless output imports directly into their accountant ledger.',
    linkedExhibitIdsJson: JSON.stringify([ex2.id]),
    status: 'OPEN',
    createdAt: BASE_MS + 5 * DAY_MS + 120_000,
  };

  const ev2 = makeEval({
    id: 'eval_inv_001',
    caseId: 'case_inv_reconciler',
    panelRole: 'INTAKE_TRIAGE',
    verdict: 'CHALLENGED',
    summary:
      'Verified recurring FX rounding pain exists, but switching friction remains open until direct ledger export compatibility is proven.',
    scores: {
      evidenceStrength: 64,
      marketSignal: 68,
      executionMoat: 42,
      survivalRisk: 58,
      composite: 61,
    },
    killCriteria: [
      {
        code: 'KC_NO_EXPORT_COMPAT',
        severity: 'CRITICAL',
        statement:
          'Fewer than 3 of 10 interviewed consultants can import reconciled CSVs into their tax ledger without manual edits.',
        status: 'OPEN',
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT',
        claim:
          'Consultants report spending 4+ hours weekly reconciling multi-currency PDFs against bank CSVs.',
        linkedExhibitIds: [ex2.id],
      },
      {
        tier: 'INFERENCE',
        claim: 'A standalone CLI stalls unless it writes native accountant import formats.',
        linkedExhibitIds: [ex2.id],
      },
    ],
    createdAt: BASE_MS + 6 * DAY_MS,
  });

  const cm2 = [
    makeComment(
      'cmt_inv_001',
      'case_inv_reconciler',
      'usr_soren',
      'Could this run as an import plugin generating standard double-entry journal rows instead of a separate ledger?',
      BASE_MS + 6 * DAY_MS + 60_000,
    ),
  ];

  const ex5: SeedExhibit = {
    id: 'exh_mcp_001',
    caseId: 'case_mcp_budget',
    authorId: 'usr_mira',
    signalType: 'SEARCH_TREND',
    sourceUrl: 'https://github.com/example/mcp-usage-reports/discussions/19',
    excerptText:
      'Maintainers cite runaway tool-call loops burning $40+ per session when agents repeatedly fetch full repository trees.',
    snapshotSha256: sha('e5f6a7b8'),
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 7 * DAY_MS,
    verifiedAt: BASE_MS + 7 * DAY_MS + 30_000,
    createdAt: BASE_MS + 7 * DAY_MS,
  };

  const ch5: SeedChallenge = {
    id: 'chl_mcp_001',
    caseId: 'case_mcp_budget',
    authorId: 'usr_soren',
    basis: 'HYPOTHESIS',
    riskCode: 'HARNESS_ABSORPTION',
    severity: 'HIGH',
    rationale:
      'Coding harnesses could add native per-session tool budgets before a separate local proxy achieves adoption.',
    linkedExhibitIdsJson: '[]',
    status: 'OPEN',
    createdAt: BASE_MS + 7 * DAY_MS + 90_000,
  };

  const ev5 = makeEval({
    id: 'eval_mcp_001',
    caseId: 'case_mcp_budget',
    panelRole: 'DISTRIBUTION_RED_TEAM',
    verdict: 'NEEDS_EVIDENCE',
    summary:
      'One discussion thread confirms loop-cost frustration, but quantitative willingness to run an extra proxy remains unproven.',
    scores: {
      evidenceStrength: 48,
      marketSignal: 62,
      executionMoat: 38,
      survivalRisk: 61,
      composite: 47,
    },
    killCriteria: [
      {
        code: 'KC_PROXY_FRICTION',
        severity: 'HIGH',
        statement:
          'Developers refuse extra localhost configuration unless drop-in middleware requires zero server edits.',
        status: 'OPEN',
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT',
        claim: 'Maintainers report runaway tool loops exceeding $40 in single sessions.',
        linkedExhibitIds: [ex5.id],
      },
      {
        tier: 'INFERENCE',
        claim: 'A transparent stdio wrapper lowers setup cost compared to custom MCP patches.',
        linkedExhibitIds: [ex5.id],
      },
    ],
    createdAt: BASE_MS + 7 * DAY_MS + 180_000,
  });

  return {
    cases: [
      makeCase({
        id: 'case_pg_drift',
        slug: 'postgres-schema-drift-pr-bot',
        authorId: 'usr_mira',
        title: 'Postgres lock-safety and schema drift PR bot',
        oneLiner:
          'Flags table-rewriting DDL and missing lock timeouts in pull requests without spinning up full database clones.',
        targetPersona: 'Backend teams running Postgres in CI with 5 to 50 engineers',
        category: 'devtools',
        paragraphs: [
          'Small backend teams frequently ship unsafe Postgres migrations because staging tables rarely match production locks or bloat.',
          'A static AST linter paired with catalog diff checks blocks destructive renames in seconds before merge.',
        ],
        lifecycleState: 'VIABLE',
        voteScore: 14,
        createdAt: BASE_MS,
        updatedAt: BASE_MS + 14_000,
        exhibits: [ex1a, ex1b],
        challenges: [ch1],
        evaluations: [ev1],
        comments: cm1,
        precedents: [],
      }),
      makeCase({
        id: 'case_inv_reconciler',
        slug: 'multi-currency-invoice-reconciler-cli',
        authorId: 'usr_devon',
        title: 'CLI multi-currency invoice reconciler for solo consultants',
        oneLiner:
          'Reconciles PDF vendor invoices against bank CSV exports while tolerating multi-currency FX rounding drift.',
        targetPersona:
          'Independent consultants and micro-agencies billing across USD, EUR, and GBP',
        category: 'devtools',
        paragraphs: [
          'Consultants billing in multiple currencies lose hours matching PDF invoices to bank CSVs when FX rounding drift exceeds ledger tolerances.',
          'This case tests whether a local CLI exporter solves the gap without forcing a full accounting suite migration.',
        ],
        lifecycleState: 'CHALLENGED',
        voteScore: 6,
        createdAt: BASE_MS + 5 * DAY_MS,
        updatedAt: BASE_MS + 6 * DAY_MS + 60_000,
        exhibits: [ex2],
        challenges: [ch2],
        evaluations: [ev2],
        comments: cm2,
        precedents: [],
      }),
      makeCase({
        id: 'case_mcp_budget',
        slug: 'local-mcp-token-budget-proxy',
        authorId: 'usr_mira',
        title: 'Local MCP stdio proxy enforcing per-session token budgets',
        oneLiner:
          'Wraps local stdio MCP servers to truncate oversized payloads and halt runaway tool loops.',
        targetPersona: 'Developers running multi-server coding agents with usage-billed APIs',
        category: 'ai-infra',
        paragraphs: [
          'Agent loops occasionally repeat expensive read calls across large repositories without a circuit breaker.',
          'Currently examining whether developers prefer a standalone proxy or harness-native budget controls.',
        ],
        lifecycleState: 'EXAMINING',
        voteScore: 4,
        createdAt: BASE_MS + 7 * DAY_MS,
        updatedAt: BASE_MS + 7 * DAY_MS + 180_000,
        exhibits: [ex5],
        challenges: [ch5],
        evaluations: [ev5],
        comments: [],
        precedents: [],
      }),
    ],
    exhibits: [ex1a, ex1b, ex2, ex5],
    challenges: [ch1, ch2, ch5],
    evaluations: [ev1, ev2, ev5],
    comments: [...cm1, ...cm2],
    precedents: [],
  };
}
