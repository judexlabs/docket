import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  CaseExportSchema,
  ChallengeInputSchema,
  EvidenceLedgerEntrySchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
} from './schemas.ts';
import { EPOCH_2026, computeCaseScores, computeHeatScore, computeQualityTier } from './scoring.ts';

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

  it('validates the canonical sample-case.json fixture and matches its scores', () => {
    const samplePath = resolve(import.meta.dirname, '../../../cases/2026/sample-case.json');
    const raw: unknown = JSON.parse(readFileSync(samplePath, 'utf8'));
    const parsed = CaseExportSchema.parse(raw);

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
    const samplePath = resolve(import.meta.dirname, '../../../cases/2026/sample-case.json');
    const raw = JSON.parse(readFileSync(samplePath, 'utf8')) as Record<string, unknown>;

    const v10 = CaseExportSchema.parse(raw);

    expect(v10.schemaVersion).toBe('1.0.0');

    const v11 = CaseExportSchema.parse({
      ...raw,
      schemaVersion: '1.1.0',
      dismissReason: 'Confirmed overlap with incumbent feature.',
      editedAt: '2026-03-17T00:00:00.000Z',
      exhibits: (raw['exhibits'] as Array<Record<string, unknown>>).map((exhibit) => ({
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
