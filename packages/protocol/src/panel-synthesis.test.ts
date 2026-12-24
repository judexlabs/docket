import { describe, expect, it } from 'vite-plus/test';
import { PanelSynthesisSchema, synthesizePanelRun } from './panel-synthesis.ts';
import type { EvaluationOutput, EvaluationVerdict, KillCriterion, PanelRole } from './schemas.ts';

function makeSeat(options: {
  panelRole: PanelRole;
  verdict: EvaluationVerdict;
  composite?: number;
  killCriteria?: KillCriterion[];
}) {
  const composite = options.composite ?? 60;

  return {
    panelRole: options.panelRole,
    verdict: options.verdict,
    summary: `${options.panelRole} returned ${options.verdict}.`,
    scores: {
      evidenceStrength: composite,
      marketSignal: composite,
      executionMoat: composite,
      survivalRisk: Math.max(0, 100 - composite),
      composite,
    },
    killCriteria: options.killCriteria ?? [],
    evidenceLedger: [],
  } satisfies EvaluationOutput;
}

describe('synthesizePanelRun', () => {
  it('returns FATAL_KILL and dismisses on 4/4 COMPLETED with >= 2 FATAL_KILL and verified exhibits', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'FATAL_KILL', composite: 20 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'FATAL_KILL', composite: 25 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 70 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'VIABLE', composite: 65 }),
      ],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.consensusVerdict).toBe('FATAL_KILL');
    expect(result.nextLifecycleState('EXAMINING')).toBe('DISMISSED');
    expect(result.nextLifecycleState('VIABLE')).toBe('DISMISSED');

    expect(result.synthesis.verdictCounts).toEqual({
      VIABLE: 2,
      CHALLENGED: 0,
      FATAL_KILL: 2,
      NEEDS_EVIDENCE: 0,
    });

    expect(result.synthesis.dissentPoints.some((point) => point.fatalDissent)).toBe(false);
    expect(() => PanelSynthesisSchema.parse(result.synthesis)).not.toThrow();
  });

  it('does not auto-dismiss FATAL_KILL when verifiedExhibitCount is 0', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'FATAL_KILL', composite: 25 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'FATAL_KILL', composite: 30 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 40 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 40 }),
      ],
      verifiedExhibitCount: 0,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.consensusVerdict).toBe('FATAL_KILL');
    expect(result.nextLifecycleState('EXAMINING')).toBe('EXAMINING');
  });

  it('marks 4/4 COMPLETED with 1 FATAL_KILL + 3 VIABLE as CHALLENGED with fatalDissent pinned first', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 72 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'FATAL_KILL', composite: 28 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 68 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'VIABLE', composite: 70 }),
      ],
      verifiedExhibitCount: 2,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.consensusVerdict).toBe('CHALLENGED');
    expect(result.synthesis.dissentPoints[0]?.fatalDissent).toBe(true);
    expect(result.synthesis.dissentPoints[0]?.roles).toEqual(['DISTRIBUTION_RED_TEAM']);
    expect(result.nextLifecycleState('VIABLE')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('EXAMINING')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('VIABLE')).not.toBe('DISMISSED');
  });

  it('never dismisses on 2/4 PARTIAL run even when both completed seats are FATAL_KILL', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'FATAL_KILL', composite: 22 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'FATAL_KILL', composite: 18 }),
      ],
      verifiedExhibitCount: 3,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('PARTIAL');
    expect(result.consensusVerdict).toBe('CHALLENGED');
    expect(result.synthesis.dissentPoints[0]?.fatalDissent).toBe(true);
    expect(result.nextLifecycleState('EXAMINING')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('FILED')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('VIABLE')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('PRECEDENT')).toBe('PRECEDENT');
  });

  it('never promotes to VIABLE on 3/4 PARTIAL run with 3 VIABLE seats', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 78 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 75 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 80 }),
      ],
      verifiedExhibitCount: 2,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('PARTIAL');
    expect(result.consensusVerdict).toBe('NEEDS_EVIDENCE');
    expect(result.nextLifecycleState('FILED')).toBe('FILED');
    expect(result.nextLifecycleState('EXAMINING')).toBe('EXAMINING');
    expect(result.nextLifecycleState('CHALLENGED')).toBe('CHALLENGED');
    expect(result.nextLifecycleState('VIABLE')).toBe('VIABLE');
  });

  it('returns VIABLE on 4/4 COMPLETED with 3 VIABLE + 1 NEEDS_EVIDENCE, verified exhibit, and zero critical blockers', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 74 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 71 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 69 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 62 }),
      ],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.consensusVerdict).toBe('VIABLE');
    expect(result.nextLifecycleState('EXAMINING')).toBe('VIABLE');
    expect(result.nextLifecycleState('CHALLENGED')).toBe('VIABLE');
  });

  it('falls back to NEEDS_EVIDENCE when 3/4 VIABLE lacks verified exhibits or has critical blockers', () => {
    const withoutExhibits = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 74 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 71 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 69 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 62 }),
      ],
      verifiedExhibitCount: 0,
      openCriticalEvidenceChallenges: 0,
    });

    expect(withoutExhibits.consensusVerdict).toBe('NEEDS_EVIDENCE');
    expect(withoutExhibits.nextLifecycleState('EXAMINING')).toBe('EXAMINING');

    const withOpenCriticalKill = synthesizePanelRun({
      seats: [
        makeSeat({
          panelRole: 'INTAKE_TRIAGE',
          verdict: 'VIABLE',
          composite: 74,
          killCriteria: [
            {
              code: 'NO_BUYER',
              severity: 'CRITICAL',
              statement: 'No identified budget owner.',
              status: 'OPEN',
            },
          ],
        }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 71 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 69 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 62 }),
      ],
      verifiedExhibitCount: 2,
      openCriticalEvidenceChallenges: 0,
    });

    expect(withOpenCriticalKill.consensusVerdict).toBe('NEEDS_EVIDENCE');
    expect(withOpenCriticalKill.nextLifecycleState('EXAMINING')).toBe('CHALLENGED');
  });

  it('emits score divergence dissent with min, max, and stdDev when composite spread >= 20', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 80 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 60 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 80 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'VIABLE', composite: 60 }),
      ],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.synthesis.scoreSpread).toEqual({
      minComposite: 60,
      maxComposite: 80,
      meanComposite: 70,
      stdDev: 10,
    });

    const spreadDissent = result.synthesis.dissentPoints.find(
      (point) => point.minComposite !== undefined && point.maxComposite !== undefined,
    );

    expect(spreadDissent).toMatchObject({
      fatalDissent: false,
      minComposite: 60,
      maxComposite: 80,
      stdDev: 10,
    });

    expect(spreadDissent?.summary).toContain('60');
    expect(spreadDissent?.summary).toContain('80');
    expect(spreadDissent?.summary).toContain('10');
  });

  it('omits score divergence dissent when spread is below 20 and handles 0/4 FAILED runs', () => {
    const tight = synthesizePanelRun({
      seats: [
        makeSeat({ panelRole: 'INTAKE_TRIAGE', verdict: 'VIABLE', composite: 70 }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 89 }),
      ],
      seatsTotal: 2,
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(tight.synthesis.dissentPoints).toEqual([]);

    const failed = synthesizePanelRun({
      seats: [],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(failed.status).toBe('FAILED');
    expect(failed.consensusVerdict).toBeNull();

    expect(failed.synthesis.scoreSpread).toEqual({
      minComposite: 0,
      maxComposite: 0,
      meanComposite: 0,
      stdDev: 0,
    });

    expect(failed.nextLifecycleState('EXAMINING')).toBe('EXAMINING');
    expect(() => PanelSynthesisSchema.parse(failed.synthesis)).not.toThrow();
  });

  it('deduplicates and orders topKillCriteria by severity and status priority', () => {
    const result = synthesizePanelRun({
      seats: [
        makeSeat({
          panelRole: 'INTAKE_TRIAGE',
          verdict: 'CHALLENGED',
          composite: 55,
          killCriteria: [
            {
              code: 'dist_gate',
              severity: 'MEDIUM',
              statement: 'Weak initial severity.',
              status: 'ADDRESSED',
            },
          ],
        }),
        makeSeat({
          panelRole: 'DISTRIBUTION_RED_TEAM',
          verdict: 'CHALLENGED',
          composite: 50,
          killCriteria: [
            {
              code: 'DIST_GATE',
              severity: 'CRITICAL',
              statement: 'Single platform gatekeeper risk.',
              status: 'OPEN',
            },
            {
              code: 'CAC_RISK',
              severity: 'HIGH',
              statement: 'Paid acquisition exceeds margin.',
              status: 'OPEN',
            },
          ],
        }),
      ],
      seatsTotal: 4,
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.synthesis.topKillCriteria).toHaveLength(2);

    expect(result.synthesis.topKillCriteria[0]).toMatchObject({
      code: 'DIST_GATE',
      severity: 'CRITICAL',
      status: 'OPEN',
    });

    expect(result.synthesis.topKillCriteria[1]).toMatchObject({
      code: 'CAC_RISK',
      severity: 'HIGH',
      status: 'OPEN',
    });
  });

  it('blocks VIABLE when a CRITICAL kill criterion is CONFIRMED_FATAL alongside OPEN or alone', () => {
    const maskedByConfirmedFatal = synthesizePanelRun({
      seats: [
        makeSeat({
          panelRole: 'INTAKE_TRIAGE',
          verdict: 'VIABLE',
          composite: 74,
          killCriteria: [
            {
              code: 'NO_BUYER',
              severity: 'CRITICAL',
              statement: 'No identified budget owner.',
              status: 'OPEN',
            },
          ],
        }),
        makeSeat({
          panelRole: 'DISTRIBUTION_RED_TEAM',
          verdict: 'VIABLE',
          composite: 71,
          killCriteria: [
            {
              code: 'no_buyer',
              severity: 'CRITICAL',
              statement: 'Confirmed absence of budget owner.',
              status: 'CONFIRMED_FATAL',
            },
          ],
        }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 69 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 62 }),
      ],
      verifiedExhibitCount: 2,
      openCriticalEvidenceChallenges: 0,
    });

    expect(maskedByConfirmedFatal.consensusVerdict).toBe('NEEDS_EVIDENCE');
    expect(maskedByConfirmedFatal.nextLifecycleState('EXAMINING')).toBe('CHALLENGED');

    const loneConfirmedFatal = synthesizePanelRun({
      seats: [
        makeSeat({
          panelRole: 'INTAKE_TRIAGE',
          verdict: 'VIABLE',
          composite: 74,
          killCriteria: [
            {
              code: 'LEGAL_BLOCK',
              severity: 'CRITICAL',
              statement: 'Confirmed regulatory ban.',
              status: 'CONFIRMED_FATAL',
            },
          ],
        }),
        makeSeat({ panelRole: 'DISTRIBUTION_RED_TEAM', verdict: 'VIABLE', composite: 71 }),
        makeSeat({ panelRole: 'MONETIZATION_RED_TEAM', verdict: 'VIABLE', composite: 69 }),
        makeSeat({ panelRole: 'MOAT_RED_TEAM', verdict: 'NEEDS_EVIDENCE', composite: 62 }),
      ],
      verifiedExhibitCount: 2,
      openCriticalEvidenceChallenges: 0,
    });

    expect(loneConfirmedFatal.consensusVerdict).toBe('NEEDS_EVIDENCE');
    expect(loneConfirmedFatal.nextLifecycleState('EXAMINING')).toBe('CHALLENGED');
  });
});
