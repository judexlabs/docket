import { describe, expect, it } from 'vite-plus/test';
import {
  CaseExportSchema,
  ChallengeInputSchema,
  EvidenceLedgerEntrySchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
} from './schemas.ts';
import { EPOCH_2026, computeCaseScores, computeHeatScore, computeQualityTier } from './scoring.ts';

const CANONICAL_V1_EXPORT = {
  schemaVersion: '1.0.0',
  license: 'CC-BY-SA-4.0',
  attributionNote:
    'Original case structure and analysis are licensed under CC BY-SA 4.0. Third-party exhibit excerpts remain owned by their respective authors and are included only as short attributed snippets.',
  id: 'case_2026_invoice_reconciler_001',
  slug: 'multi-currency-invoice-reconciler-cli',
  title: 'CLI multi-currency invoice reconciler for solo consultants',
  oneLiner:
    'Reconciles PDF vendor invoices against bank CSV exports while tolerating multi-currency FX rounding drift.',
  targetPersona: 'Independent consultants and micro-agencies billing across USD, EUR, and GBP',
  category: 'devtools',
  lifecycleState: 'CHALLENGED',
  qualityTier: 'STRESS_TESTED',
  createdAt: '2026-03-15T12:00:00.000Z',
  updatedAt: '2026-03-16T09:30:00.000Z',
  voteScore: 2,
  scores: {
    composite: 61,
    evidenceStrength: 64,
    marketSignal: 68,
    executionMoat: 42,
    survivalRisk: 58,
    heatScore: 142.199181,
  },
  exhibits: [
    {
      id: 'exh_001',
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://github.com/example/example-accounting-cli/issues/42',
      excerptText:
        'Teams spend 4+ hours every Monday manually matching PDF vendor invoices against bank CSV exports because existing accounting tools reject multi-currency rounding differences above 0.02.',
      snapshotSha256: '295008c065095a08b0287779988bc8d460c041d0ebbf2b1652e0324373860d35',
      httpStatus: 200,
      verificationStatus: 'VERIFIED',
      capturedAt: '2026-03-15T12:05:00.000Z',
      verifiedAt: '2026-03-15T12:06:00.000Z',
    },
  ],
  challenges: [
    {
      id: 'chl_001',
      basis: 'EVIDENCE',
      riskCode: 'SWITCHING_FRICTION',
      severity: 'CRITICAL',
      rationale:
        "Solo consultants already tied to bookkeeping suites rarely migrate solely for FX rounding tolerance unless the tool exports directly into their accountant's ledger format.",
      linkedExhibitIds: ['exh_001'],
      status: 'OPEN',
      createdAt: '2026-03-15T18:10:00.000Z',
    },
  ],
  evaluations: [
    {
      id: 'eval_001',
      panelRole: 'INTAKE_TRIAGE',
      verdict: 'CHALLENGED',
      summary:
        'Verified recurring FX rounding pain exists, but switching friction remains unresolved until direct ledger export compatibility is demonstrated.',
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
            'Fewer than 3 of 10 interviewed consultants can import reconciled output into their existing tax ledger without manual edits.',
          status: 'OPEN',
        },
      ],
      evidenceLedger: [
        {
          tier: 'VERIFIED_FACT',
          claim:
            'Users report spending 4+ hours weekly reconciling multi-currency PDF invoices against bank CSV exports when rounding variance exceeds 0.02.',
          linkedExhibitIds: ['exh_001'],
        },
        {
          tier: 'INFERENCE',
          claim:
            'A standalone reconciler faces adoption drag unless it plugs into existing accounting exports rather than replacing them.',
          linkedExhibitIds: ['exh_001'],
        },
      ],
      createdAt: '2026-03-16T09:30:00.000Z',
    },
  ],
  precedents: [],
} as const;

describe('scoring and evidence contracts', () => {
  it('applies exact -1.92 offset when hasVerifiedExhibit is false and stays monotonic over time', () => {
    const baseTime = EPOCH_2026 + 90_000;

    const verified = computeHeatScore({
      weightedPoints: 12,
      hasVerifiedExhibit: true,
      createdAtSec: baseTime,
    });

    const unverified = computeHeatScore({
      weightedPoints: 12,
      hasVerifiedExhibit: false,
      createdAtSec: baseTime,
    });

    const newer = computeHeatScore({
      weightedPoints: 12,
      hasVerifiedExhibit: true,
      createdAtSec: baseTime + 1,
    });

    expect(unverified - verified).toBeCloseTo(-1.92, 10);
    expect(newer).toBeGreaterThan(verified);
  });

  it('guards non-finite numeric scoring inputs', () => {
    const score = computeHeatScore({
      weightedPoints: Number.NaN,
      hasVerifiedExhibit: true,
      createdAtSec: Number.POSITIVE_INFINITY,
    });

    expect(Number.isFinite(score)).toBe(true);
    expect(score).toBe(0);
  });

  it('progresses quality tier from UNVERIFIED to PRECEDENT_BACKED', () => {
    expect(
      computeQualityTier({
        verifiedExhibitCount: 0,
        evaluationCount: 0,
        evidenceChallengeCount: 0,
        shippedOrShutdownPrecedentCount: 0,
      }),
    ).toBe('UNVERIFIED');

    expect(
      computeQualityTier({
        verifiedExhibitCount: 1,
        evaluationCount: 0,
        evidenceChallengeCount: 0,
        shippedOrShutdownPrecedentCount: 0,
      }),
    ).toBe('EVIDENCED');

    expect(
      computeQualityTier({
        verifiedExhibitCount: 1,
        evaluationCount: 1,
        evidenceChallengeCount: 0,
        shippedOrShutdownPrecedentCount: 0,
      }),
    ).toBe('STRESS_TESTED');

    expect(
      computeQualityTier({
        verifiedExhibitCount: 1,
        evaluationCount: 0,
        evidenceChallengeCount: 1,
        shippedOrShutdownPrecedentCount: 0,
      }),
    ).toBe('STRESS_TESTED');

    expect(
      computeQualityTier({
        verifiedExhibitCount: 1,
        evaluationCount: 1,
        evidenceChallengeCount: 1,
        shippedOrShutdownPrecedentCount: 1,
      }),
    ).toBe('PRECEDENT_BACKED');
  });

  it('rejects INFERENCE ledger entries and EVIDENCE challenges without linkedExhibitIds', () => {
    expect(
      EvidenceLedgerEntrySchema.safeParse({
        tier: 'INFERENCE',
        claim: 'Users will churn without ledger export support.',
        linkedExhibitIds: [],
      }).success,
    ).toBe(false);

    expect(
      EvidenceLedgerEntrySchema.safeParse({
        tier: 'INFERENCE',
        claim: 'Users will churn without ledger export support.',
        linkedExhibitIds: ['exh_001'],
      }).success,
    ).toBe(true);

    expect(
      ChallengeInputSchema.safeParse({
        basis: 'EVIDENCE',
        riskCode: 'SWITCHING_FRICTION',
        severity: 'CRITICAL',
        rationale: 'Switching away from existing accounting software is costly.',
        linkedExhibitIds: [],
      }).success,
    ).toBe(false);
  });

  it('validates a canonical v1.0.0 CaseExport fixture and matches its scores', () => {
    const parsed = CaseExportSchema.parse(CANONICAL_V1_EXPORT);

    const computed = computeCaseScores({
      exhibits: parsed.exhibits,
      challenges: parsed.challenges,
      evaluations: parsed.evaluations,
      precedents: parsed.precedents,
      voteScore: parsed.voteScore,
      createdAtSec: Date.parse(parsed.createdAt) / 1000,
    });

    expect(computed.qualityTier).toBe(parsed.qualityTier);
    expect(computed.composite).toBe(parsed.scores.composite);
    expect(computed.evidenceStrength).toBe(parsed.scores.evidenceStrength);
    expect(computed.marketSignal).toBe(parsed.scores.marketSignal);
    expect(computed.executionMoat).toBe(parsed.scores.executionMoat);
    expect(computed.survivalRisk).toBe(parsed.scores.survivalRisk);
    expect(computed.heatScore).toBeCloseTo(parsed.scores.heatScore, 6);
  });

  it('handles prototype-like panelRole keys safely during evaluation aggregation', () => {
    const computed = computeCaseScores({
      exhibits: [],
      challenges: [],
      evaluations: [
        {
          panelRole: 'INTAKE_TRIAGE',
          scores: {
            evidenceStrength: 50,
            marketSignal: 60,
            executionMoat: 40,
            survivalRisk: 30,
            composite: 55,
          },
        },
        {
          panelRole: 'constructor',
          scores: {
            evidenceStrength: 100,
            marketSignal: 100,
            executionMoat: 100,
            survivalRisk: 0,
            composite: 100,
          },
        },
      ],
      precedents: [],
      voteScore: 0,
      createdAtSec: EPOCH_2026,
    });

    expect(computed.composite).toBe(55);
  });

  it('rejects unsafe schemes and private hosts in exhibit and precedent URL schemas', () => {
    expect(
      ExhibitInputSchema.safeParse({
        signalType: 'OPEN_ISSUE',
        sourceUrl: 'http://github.com/org/repo/issues/1',
        excerptText: 'Valid excerpt',
      }).success,
    ).toBe(false);

    expect(
      ExhibitInputSchema.safeParse({
        signalType: 'OPEN_ISSUE',
        sourceUrl: 'https://127.0.0.1/internal',
        excerptText: 'Valid excerpt',
      }).success,
    ).toBe(false);

    expect(
      PrecedentInputSchema.safeParse({
        name: 'Unsafe precedent',
        repoUrl: 'javascript:alert(1)',
        outcome: 'IN_PROGRESS',
        summary: 'A summary that is long enough.',
      }).success,
    ).toBe(false);

    expect(
      PrecedentInputSchema.safeParse({
        name: 'Private precedent',
        liveUrl: 'https://169.254.169.254/latest/meta-data',
        outcome: 'SHIPPED_ACTIVE',
        summary: 'A summary that is long enough.',
      }).success,
    ).toBe(false);

    expect(
      PrecedentInputSchema.safeParse({
        name: 'Valid precedent',
        outcome: 'IN_PROGRESS',
        summary: 'A summary that is long enough.',
      }).success,
    ).toBe(true);
  });

  it('excludes PENDING and REJECTED terminal precedents from PRECEDENT_BACKED, weightedPoints, and heatScore', () => {
    const baseInput = {
      exhibits: [{ verificationStatus: 'VERIFIED' as const }],
      challenges: [],
      evaluations: [],
      voteScore: 0,
      createdAtSec: EPOCH_2026,
    };

    const withPending = computeCaseScores({
      ...baseInput,
      precedents: [{ outcome: 'SHIPPED_ACTIVE', verificationStatus: 'PENDING' }],
    });

    const withRejected = computeCaseScores({
      ...baseInput,
      precedents: [{ outcome: 'SHUTDOWN_CONFIRMED_KILL', verificationStatus: 'REJECTED' }],
    });

    const withVerified = computeCaseScores({
      ...baseInput,
      precedents: [{ outcome: 'SHIPPED_ACTIVE', verificationStatus: 'VERIFIED' }],
    });

    const withLegacyDefault = computeCaseScores({
      ...baseInput,
      precedents: [{ outcome: 'SHIPPED_ACTIVE' }],
    });

    expect(withPending.shippedOrShutdownPrecedentCount).toBe(0);
    expect(withPending.qualityTier).toBe('EVIDENCED');
    expect(withPending.weightedPoints).toBe(6);

    expect(withRejected.shippedOrShutdownPrecedentCount).toBe(0);
    expect(withRejected.qualityTier).toBe('EVIDENCED');
    expect(withRejected.weightedPoints).toBe(6);

    expect(withVerified.shippedOrShutdownPrecedentCount).toBe(1);
    expect(withVerified.qualityTier).toBe('PRECEDENT_BACKED');
    expect(withVerified.weightedPoints).toBe(18);
    expect(withVerified.heatScore).toBeGreaterThan(withPending.heatScore);

    expect(withLegacyDefault.shippedOrShutdownPrecedentCount).toBe(1);
    expect(withLegacyDefault.qualityTier).toBe('PRECEDENT_BACKED');
    expect(withLegacyDefault.weightedPoints).toBe(18);
  });

  it('parses both schemaVersion 1.0.0 and 1.1.0 in CaseExportSchema', () => {
    const v10 = CaseExportSchema.parse(CANONICAL_V1_EXPORT);

    expect(v10.schemaVersion).toBe('1.0.0');

    const v11 = CaseExportSchema.parse({
      ...CANONICAL_V1_EXPORT,
      schemaVersion: '1.1.0',
      dismissReason: 'Confirmed overlap with incumbent feature.',
      editedAt: '2026-03-17T00:00:00.000Z',
      exhibits: CANONICAL_V1_EXPORT.exhibits.map((exhibit) => ({
        ...exhibit,
        excerptMatchStatus: 'EXACT',
      })),
      precedents: [
        {
          id: 'prc_001',
          name: 'Prior Tool',
          outcome: 'SHIPPED_ACTIVE',
          verificationStatus: 'VERIFIED',
          summary: 'Shipped and remains actively maintained in production.',
          createdAt: '2026-03-17T01:00:00.000Z',
        },
      ],
    });

    expect(v11.schemaVersion).toBe('1.1.0');
    expect(v11.dismissReason).toBe('Confirmed overlap with incumbent feature.');
    expect(v11.editedAt).toBe('2026-03-17T00:00:00.000Z');
    expect(v11.exhibits[0]?.excerptMatchStatus).toBe('EXACT');
    expect(v11.precedents[0]?.verificationStatus).toBe('VERIFIED');
  });
});
