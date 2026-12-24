import { BASE_MS, DAY_MS, makeCase, makeComment, makeEval, sha } from './seed-helpers.ts';
import type { SeedData } from './seed-types.ts';

type SeedChallenge = SeedData['challenges'][number];

type SeedExhibit = SeedData['exhibits'][number];

type SeedPrecedent = SeedData['precedents'][number];

export function buildArchiveAndFiledCases() {
  const ex3: SeedExhibit = {
    id: 'exh_cmt_001',
    caseId: 'case_ai_commit',
    authorId: 'usr_soren',
    signalType: 'COMPETITOR_PRICING',
    sourceUrl: 'https://docs.example.org/editors/commit-generation-included',
    excerptText:
      'Three major editors include single-click commit message generation in existing subscriptions at zero extra marginal charge.',
    snapshotSha256: sha('c3d4e5f6'),
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 2 * DAY_MS,
    verifiedAt: BASE_MS + 2 * DAY_MS + 60_000,
    createdAt: BASE_MS + 2 * DAY_MS,
  };

  const ch3a: SeedChallenge = {
    id: 'chl_cmt_001',
    caseId: 'case_ai_commit',
    authorId: 'usr_mira',
    basis: 'EVIDENCE',
    riskCode: 'BUNDLED_COMMODITY',
    severity: 'CRITICAL',
    rationale:
      'Standalone SaaS cannot charge monthly subscriptions when every primary editor ships equivalent commit summaries built in.',
    linkedExhibitIdsJson: JSON.stringify([ex3.id]),
    status: 'CONFIRMED_FATAL',
    createdAt: BASE_MS + 2 * DAY_MS + 120_000,
  };

  const ch3b: SeedChallenge = {
    id: 'chl_cmt_002',
    caseId: 'case_ai_commit',
    authorId: 'usr_devon',
    basis: 'HYPOTHESIS',
    riskCode: 'ENTERPRISE_COMPLIANCE',
    severity: 'MEDIUM',
    rationale:
      'Security teams may hesitate to grant hosted third-party services read access to staged source diffs just for commit text.',
    linkedExhibitIdsJson: '[]',
    status: 'OPEN',
    createdAt: BASE_MS + 2 * DAY_MS + 180_000,
  };

  const ev3 = makeEval({
    id: 'eval_cmt_001',
    caseId: 'case_ai_commit',
    panelRole: 'MONETIZATION_RED_TEAM',
    verdict: 'FATAL_KILL',
    summary:
      'Dismissed to the Kill Log: standalone willingness to pay collapsed after bundled IDE generation reached $0 marginal cost.',
    scores: {
      evidenceStrength: 82,
      marketSignal: 18,
      executionMoat: 10,
      survivalRisk: 92,
      composite: 24,
    },
    killCriteria: [
      {
        code: 'KC_ZERO_WTP',
        severity: 'CRITICAL',
        statement: 'Incumbent editors bundle identical functionality at zero additional seat cost.',
        status: 'CONFIRMED_FATAL',
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT',
        claim: 'Major code editors bundle commit message generation inside existing seats.',
        linkedExhibitIds: [ex3.id],
      },
      {
        tier: 'INFERENCE',
        claim:
          'A single-feature hosted wrapper lacks pricing leverage against bundled platform defaults.',
        linkedExhibitIds: [ex3.id],
      },
    ],
    createdAt: BASE_MS + 2 * DAY_MS + 240_000,
  });

  const cm3 = [
    makeComment(
      'cmt_cmt_001',
      'case_ai_commit',
      'usr_soren',
      'Archival note: saved two weeks of billing integration work by documenting this kill condition before coding.',
      BASE_MS + 3 * DAY_MS,
    ),
  ];

  const ex4a: SeedExhibit = {
    id: 'exh_sql_001',
    caseId: 'case_sqlite_backup',
    authorId: 'usr_devon',
    signalType: 'FIELD_DATA',
    sourceUrl: 'https://github.com/example/sqlite-r2-sync/releases/tag/v1.2.0',
    excerptText:
      'Production deployment across 14 single-node apps restored point-in-time WAL snapshots within 18 seconds during drill testing.',
    snapshotSha256: sha('d4e5f6a7'),
    r2SnapshotKey: null,
    httpStatus: 200,
    verificationStatus: 'VERIFIED',
    excerptMatchStatus: 'EXACT',
    excerptMatchScore: 1,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 3 * DAY_MS,
    verifiedAt: BASE_MS + 3 * DAY_MS + 30_000,
    createdAt: BASE_MS + 3 * DAY_MS,
  };

  const pr4: SeedPrecedent = {
    id: 'prc_sql_001',
    caseId: 'case_sqlite_backup',
    authorId: 'usr_devon',
    name: 'sqlite-r2-sync',
    repoUrl: 'https://github.com/example/sqlite-r2-sync',
    liveUrl: 'https://sqlite-sync.example.org',
    outcome: 'SHIPPED_ACTIVE',
    summary:
      'Lightweight WAL streaming daemon with automatic checksum verification and restore drills shipped and actively maintained.',
    verificationStatus: 'VERIFIED',
    verifiedBy: 'usr_mira',
    verifiedAt: BASE_MS + 4 * DAY_MS + 10_000,
    createdAt: BASE_MS + 4 * DAY_MS,
  };

  const ev4 = makeEval({
    id: 'eval_sql_001',
    caseId: 'case_sqlite_backup',
    panelRole: 'MOAT_RED_TEAM',
    verdict: 'VIABLE',
    summary:
      'Confirmed shipped precedent demonstrates reliable demand for zero-config SQLite disaster recovery backed by object storage.',
    scores: {
      evidenceStrength: 86,
      marketSignal: 79,
      executionMoat: 64,
      survivalRisk: 24,
      composite: 76,
    },
    killCriteria: [
      {
        code: 'KC_RESTORE_DRILL',
        severity: 'HIGH',
        statement:
          'Automated restore verification must complete cleanly without corrupting active WAL frames.',
        status: 'ADDRESSED',
      },
    ],
    evidenceLedger: [
      {
        tier: 'VERIFIED_FACT',
        claim: 'Point-in-time WAL restore drills completed within 18 seconds across 14 apps.',
        linkedExhibitIds: [ex4a.id],
      },
      {
        tier: 'INFERENCE',
        claim: 'Scheduled restore verification differentiates this daemon from raw cron copies.',
        linkedExhibitIds: [ex4a.id],
      },
    ],
    createdAt: BASE_MS + 4 * DAY_MS + 60_000,
  });

  const ex6: SeedExhibit = {
    id: 'exh_env_001',
    caseId: 'case_env_diff',
    authorId: 'usr_soren',
    signalType: 'USER_COMPLAINT',
    sourceUrl: 'https://github.com/example/deploy-checklists/issues/7',
    excerptText:
      'Production rollout failed after a staging environment variable rename never reached deployment configs.',
    snapshotSha256: sha('0'),
    r2SnapshotKey: null,
    httpStatus: null,
    verificationStatus: 'PENDING',
    excerptMatchStatus: 'PENDING',
    excerptMatchScore: null,
    fetchedPreview: null,
    verificationNote: null,
    capturedAt: BASE_MS + 8 * DAY_MS,
    verifiedAt: null,
    createdAt: BASE_MS + 8 * DAY_MS,
  };

  return {
    cases: [
      makeCase({
        id: 'case_ai_commit',
        slug: 'hosted-ai-commit-message-saas',
        authorId: 'usr_soren',
        title: 'Hosted AI commit message generator SaaS',
        oneLiner:
          'Subscription web service generating conventional commit messages from staged git diffs via hosted API.',
        targetPersona: 'Individual developers seeking automated commit formatting',
        category: 'ai-infra',
        paragraphs: [
          'Proposed charging $9/month for hosted diff-to-commit generation across Git repositories.',
          'Dismissed to the Kill Log after confirming bundled IDE defaults removed standalone willingness to pay.',
        ],
        lifecycleState: 'DISMISSED',
        voteScore: 2,
        dismissReason:
          'Bundled IDE commit generation reached $0 marginal cost, eliminating standalone SaaS willingness to pay.',
        createdAt: BASE_MS + 2 * DAY_MS,
        updatedAt: BASE_MS + 3 * DAY_MS,
        exhibits: [ex3],
        challenges: [ch3a, ch3b],
        evaluations: [ev3],
        comments: cm3,
        precedents: [],
      }),
      makeCase({
        id: 'case_sqlite_backup',
        slug: 'zero-config-sqlite-r2-backup-daemon',
        authorId: 'usr_devon',
        title: 'Zero-config SQLite WAL backup and restore-drill daemon',
        oneLiner:
          'Streams incremental SQLite WAL segments to object storage and executes scheduled restore checksum drills.',
        targetPersona: 'Indie operators running single-node SQLite web services',
        category: 'data',
        paragraphs: [
          'Operators trust SQLite backups only after verifying restores automatically on isolated temp files.',
          'Shipped precedent demonstrates sustained adoption when recovery verification is built in.',
        ],
        lifecycleState: 'PRECEDENT',
        voteScore: 18,
        createdAt: BASE_MS + 3 * DAY_MS,
        updatedAt: BASE_MS + 4 * DAY_MS + 60_000,
        exhibits: [ex4a],
        challenges: [],
        evaluations: [ev4],
        comments: [],
        precedents: [pr4],
      }),
      makeCase({
        id: 'case_env_diff',
        slug: 'encrypted-dotenv-diff-notifier',
        authorId: 'usr_soren',
        title: 'Encrypted environment-key drift notifier for deploy checks',
        oneLiner:
          'Compares hashed environment variable key sets across staging and production without storing secret values.',
        targetPersona:
          'Small web teams deploying multiple environments without enterprise secret suites',
        category: 'security',
        paragraphs: [
          'Missing environment variable keys break deployments far more often than leaked values do.',
          'Freshly filed pending external exhibit verification and initial intake evaluation.',
        ],
        lifecycleState: 'FILED',
        voteScore: 0,
        createdAt: BASE_MS + 8 * DAY_MS,
        updatedAt: BASE_MS + 8 * DAY_MS,
        exhibits: [ex6],
        challenges: [],
        evaluations: [],
        comments: [],
        precedents: [],
      }),
    ],
    exhibits: [ex3, ex4a, ex6],
    challenges: [ch3a, ch3b],
    evaluations: [ev3, ev4],
    comments: cm3,
    precedents: [pr4],
  };
}
