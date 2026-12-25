import { z } from 'zod';
import { resolveNextStateAfterEvaluation } from './lifecycle.ts';
import {
  type ChallengeSeverity,
  type ChallengeStatus,
  type EvaluationOutput,
  type EvaluationVerdict,
  type KillCriterion,
  KillCriterionSchema,
  type LifecycleState,
  type PanelRole,
  PanelRoleSchema,
} from './schemas.ts';

const DEFAULT_SEATS_TOTAL = 4;

const SCORE_SPREAD_DISSENT_THRESHOLD = 20;

const MAX_TOP_KILL_CRITERIA = 12;

const SEVERITY_RANK: Record<ChallengeSeverity, number> = {
  CRITICAL: 3,
  HIGH: 2,
  MEDIUM: 1,
};

const STATUS_RANK: Record<ChallengeStatus, number> = {
  CONFIRMED_FATAL: 3,
  OPEN: 2,
  ADDRESSED: 1,
};

const PanelVerdictCountsSchema = z.object({
  VIABLE: z.number().int().min(0),
  CHALLENGED: z.number().int().min(0),
  FATAL_KILL: z.number().int().min(0),
  NEEDS_EVIDENCE: z.number().int().min(0),
});

const PanelScoreSpreadSchema = z.object({
  minComposite: z.number().finite().min(0).max(100),
  maxComposite: z.number().finite().min(0).max(100),
  meanComposite: z.number().finite().min(0).max(100),
  stdDev: z.number().finite().min(0).max(100),
});

const PanelDissentPointSchema = z.object({
  topic: z.string().min(1).max(160),
  summary: z.string().min(1).max(1000),
  fatalDissent: z.boolean().default(false),
  roles: z.array(PanelRoleSchema),
  minComposite: z.number().finite().min(0).max(100).optional(),
  maxComposite: z.number().finite().min(0).max(100).optional(),
  stdDev: z.number().finite().min(0).max(100).optional(),
});

export const PanelSynthesisSchema = z.object({
  seatsCompleted: z.number().int().min(0),
  seatsTotal: z.number().int().min(1),
  verdictCounts: PanelVerdictCountsSchema,
  scoreSpread: PanelScoreSpreadSchema,
  consensusPoints: z.array(z.string().min(1).max(500)),
  dissentPoints: z.array(PanelDissentPointSchema),
  topKillCriteria: z.array(KillCriterionSchema),
});

export type PanelSynthesis = z.infer<typeof PanelSynthesisSchema>;

function normalizeNonNegativeInteger(value: number) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

function normalizeSeatsTotal(value: number | undefined) {
  return value !== undefined && Number.isSafeInteger(value) && value >= 1
    ? value
    : DEFAULT_SEATS_TOTAL;
}

function clamp100(value: number) {
  if (!Number.isFinite(value) || value < 0) {
    return 0;
  }

  return value > 100 ? 100 : value;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function uniqueRoles(roles: ReadonlyArray<PanelRole>) {
  return [...new Set(roles)];
}

function computeScoreSpread(seats: ReadonlyArray<EvaluationOutput>) {
  if (seats.length === 0) {
    return {
      minComposite: 0,
      maxComposite: 0,
      meanComposite: 0,
      stdDev: 0,
    };
  }

  const composites = seats.map((seat) => clamp100(seat.scores.composite));
  const minComposite = round2(Math.min(...composites));
  const maxComposite = round2(Math.max(...composites));
  const sum = composites.reduce((acc, score) => acc + score, 0);
  const mean = sum / composites.length;

  const variance =
    composites.reduce((acc, score) => acc + (score - mean) ** 2, 0) / composites.length;

  return {
    minComposite,
    maxComposite,
    meanComposite: round2(mean),
    stdDev: round2(Math.sqrt(variance)),
  };
}

function deduplicateKillCriteria(seats: ReadonlyArray<EvaluationOutput>) {
  const byCode = new Map<string, KillCriterion>();
  const roleCountByCode = new Map<string, Set<PanelRole>>();

  for (const seat of seats) {
    for (const criterion of seat.killCriteria) {
      const normalizedKey = criterion.code.trim().toUpperCase();
      const seenRoles = roleCountByCode.get(normalizedKey) ?? new Set<PanelRole>();

      seenRoles.add(seat.panelRole);

      roleCountByCode.set(normalizedKey, seenRoles);

      const existing = byCode.get(normalizedKey);

      if (!existing) {
        byCode.set(normalizedKey, criterion);

        continue;
      }

      const incomingSeverity = SEVERITY_RANK[criterion.severity];
      const existingSeverity = SEVERITY_RANK[existing.severity];
      const incomingStatus = STATUS_RANK[criterion.status];
      const existingStatus = STATUS_RANK[existing.status];

      if (
        incomingSeverity > existingSeverity ||
        (incomingSeverity === existingSeverity && incomingStatus > existingStatus)
      ) {
        byCode.set(normalizedKey, criterion);
      }
    }
  }

  const sorted = [...byCode.values()].sort((left, right) => {
    const severityDiff = SEVERITY_RANK[right.severity] - SEVERITY_RANK[left.severity];

    if (severityDiff !== 0) {
      return severityDiff;
    }

    const statusDiff = STATUS_RANK[right.status] - STATUS_RANK[left.status];

    if (statusDiff !== 0) {
      return statusDiff;
    }

    return left.code.localeCompare(right.code);
  });

  const sharedCodes = sorted
    .filter(
      (criterion) => (roleCountByCode.get(criterion.code.trim().toUpperCase())?.size ?? 0) >= 2,
    )
    .map((criterion) => criterion.code);

  const openCriticalKillCount = sorted.filter(
    (criterion) =>
      criterion.severity === 'CRITICAL' &&
      (criterion.status === 'OPEN' || criterion.status === 'CONFIRMED_FATAL'),
  ).length;

  return {
    topKillCriteria: sorted.slice(0, MAX_TOP_KILL_CRITERIA),
    sharedCodes,
    openCriticalKillCount,
  };
}

function resolveConsensusVerdict(input: {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  seatsTotal: number;
  verdictCounts: Record<EvaluationVerdict, number>;
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
  openCriticalKillCount: number;
}) {
  const { status, seatsTotal, verdictCounts } = input;

  if (status === 'FAILED') {
    return null satisfies EvaluationVerdict | null;
  }

  if (status === 'PARTIAL') {
    return (
      verdictCounts.FATAL_KILL > 0 || verdictCounts.CHALLENGED > 0 ? 'CHALLENGED' : 'NEEDS_EVIDENCE'
    ) satisfies EvaluationVerdict;
  }

  if (verdictCounts.FATAL_KILL >= 2) {
    return 'FATAL_KILL' satisfies EvaluationVerdict;
  }

  if (verdictCounts.FATAL_KILL === 1 || verdictCounts.CHALLENGED > 0) {
    return 'CHALLENGED' satisfies EvaluationVerdict;
  }

  const viableThreshold = Math.ceil(seatsTotal * 0.75);

  if (
    verdictCounts.VIABLE >= viableThreshold &&
    input.verifiedExhibitCount >= 1 &&
    input.openCriticalEvidenceChallenges === 0 &&
    input.openCriticalKillCount === 0
  ) {
    return 'VIABLE' satisfies EvaluationVerdict;
  }

  return 'NEEDS_EVIDENCE' satisfies EvaluationVerdict;
}

function buildConsensusPoints(input: {
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
  seatsCompleted: number;
  seatsTotal: number;
  consensusVerdict: EvaluationVerdict | null;
  verdictCounts: Record<EvaluationVerdict, number>;
  scoreSpread: PanelSynthesis['scoreSpread'];
  verifiedExhibitCount: number;
  sharedCodes: ReadonlyArray<string>;
}) {
  if (input.status === 'FAILED' || input.consensusVerdict === null) {
    return [];
  }

  const points: string[] = [];

  const verdictEntries = (
    Object.entries(input.verdictCounts) as Array<[EvaluationVerdict, number]>
  ).filter(([, count]) => count > 0);

  const firstVerdictEntry = verdictEntries[0];

  if (verdictEntries.length === 1 && firstVerdictEntry !== undefined && input.seatsCompleted >= 2) {
    points.push(
      `All ${input.seatsCompleted}/${input.seatsTotal} completed seats returned ${firstVerdictEntry[0]}.`,
    );
  } else if (input.verdictCounts[input.consensusVerdict] >= 2) {
    points.push(
      `${input.verdictCounts[input.consensusVerdict]}/${input.seatsCompleted} completed seats returned ${input.consensusVerdict}.`,
    );
  }

  const spread = round2(input.scoreSpread.maxComposite - input.scoreSpread.minComposite);

  if (input.seatsCompleted >= 2 && spread < SCORE_SPREAD_DISSENT_THRESHOLD) {
    points.push(
      `Composite scores converged between ${input.scoreSpread.minComposite} and ${input.scoreSpread.maxComposite} (stdDev ${input.scoreSpread.stdDev}).`,
    );
  }

  if (input.consensusVerdict === 'VIABLE' && input.verifiedExhibitCount >= 1) {
    points.push(
      `Supported by ${input.verifiedExhibitCount} verified exhibit(s) with no open critical blockers.`,
    );
  }

  if (input.sharedCodes.length > 0) {
    points.push(`Shared risk codes across seats: ${input.sharedCodes.join(', ')}.`.slice(0, 500));
  }

  return points;
}

function buildDissentPoints(input: {
  seats: ReadonlyArray<EvaluationOutput>;
  consensusVerdict: EvaluationVerdict | null;
  verdictCounts: Record<EvaluationVerdict, number>;
  scoreSpread: PanelSynthesis['scoreSpread'];
}) {
  const dissentPoints: PanelSynthesis['dissentPoints'] = [];

  const fatalRoles = uniqueRoles(
    input.seats.filter((seat) => seat.verdict === 'FATAL_KILL').map((seat) => seat.panelRole),
  );

  if (input.verdictCounts.FATAL_KILL > 0 && input.consensusVerdict !== 'FATAL_KILL') {
    dissentPoints.push({
      topic: 'Fatal kill dissent',
      summary: `${input.verdictCounts.FATAL_KILL} seat(s) returned FATAL_KILL without reaching full-panel auto-dismiss consensus; human review required.`,
      fatalDissent: true,
      roles: fatalRoles,
    });
  }

  const verdictEntries = (
    Object.entries(input.verdictCounts) as Array<[EvaluationVerdict, number]>
  ).filter(([, count]) => count > 0);

  if (verdictEntries.length >= 2) {
    const breakdown = verdictEntries.map(([verdict, count]) => `${count} ${verdict}`).join(', ');

    dissentPoints.push({
      topic: 'Verdict divergence',
      summary: `Seats disagreed across verdicts: ${breakdown}.`,
      fatalDissent: false,
      roles: uniqueRoles(input.seats.map((seat) => seat.panelRole)),
    });
  }

  const spread = round2(input.scoreSpread.maxComposite - input.scoreSpread.minComposite);

  if (input.seats.length >= 2 && spread >= SCORE_SPREAD_DISSENT_THRESHOLD) {
    const extremeRoles = uniqueRoles(
      input.seats
        .filter((seat) => {
          const score = round2(clamp100(seat.scores.composite));

          return (
            score === input.scoreSpread.minComposite || score === input.scoreSpread.maxComposite
          );
        })
        .map((seat) => seat.panelRole),
    );

    dissentPoints.push({
      topic: 'Composite score divergence',
      summary: `Composite scores span ${input.scoreSpread.minComposite}-${input.scoreSpread.maxComposite} (spread ${spread}, stdDev ${input.scoreSpread.stdDev}).`,
      fatalDissent: false,
      roles: extremeRoles,
      minComposite: input.scoreSpread.minComposite,
      maxComposite: input.scoreSpread.maxComposite,
      stdDev: input.scoreSpread.stdDev,
    });
  }

  return dissentPoints;
}

export function synthesizePanelRun(input: {
  seats: ReadonlyArray<EvaluationOutput>;
  seatsTotal?: number;
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
}) {
  const seatsTotal = normalizeSeatsTotal(input.seatsTotal);
  const seatsCompleted = input.seats.length;
  const verifiedExhibitCount = normalizeNonNegativeInteger(input.verifiedExhibitCount);

  const openCriticalEvidenceChallenges = normalizeNonNegativeInteger(
    input.openCriticalEvidenceChallenges,
  );

  const status: 'COMPLETED' | 'PARTIAL' | 'FAILED' =
    seatsCompleted === 0 ? 'FAILED' : seatsCompleted >= seatsTotal ? 'COMPLETED' : 'PARTIAL';

  const verdictCounts: Record<EvaluationVerdict, number> = {
    VIABLE: 0,
    CHALLENGED: 0,
    FATAL_KILL: 0,
    NEEDS_EVIDENCE: 0,
  };

  for (const seat of input.seats) {
    verdictCounts[seat.verdict] += 1;
  }

  const scoreSpread = computeScoreSpread(input.seats);

  const { topKillCriteria, sharedCodes, openCriticalKillCount } = deduplicateKillCriteria(
    input.seats,
  );

  const consensusVerdict = resolveConsensusVerdict({
    status,
    seatsTotal,
    verdictCounts,
    verifiedExhibitCount,
    openCriticalEvidenceChallenges,
    openCriticalKillCount,
  });

  const consensusPoints = buildConsensusPoints({
    status,
    seatsCompleted,
    seatsTotal,
    consensusVerdict,
    verdictCounts,
    scoreSpread,
    verifiedExhibitCount,
    sharedCodes,
  });

  const dissentPoints = buildDissentPoints({
    seats: input.seats,
    consensusVerdict,
    verdictCounts,
    scoreSpread,
  });

  const synthesis = PanelSynthesisSchema.parse({
    seatsCompleted,
    seatsTotal,
    verdictCounts,
    scoreSpread,
    consensusPoints,
    dissentPoints,
    topKillCriteria,
  });

  const nextLifecycleState = (current: LifecycleState) => {
    if (current === 'PRECEDENT' || current === 'DISMISSED' || status === 'FAILED') {
      return current;
    }

    if (status === 'PARTIAL') {
      return (
        verdictCounts.FATAL_KILL > 0 || verdictCounts.CHALLENGED > 0 ? 'CHALLENGED' : current
      ) satisfies LifecycleState;
    }

    if (consensusVerdict === null) {
      return current;
    }

    return resolveNextStateAfterEvaluation({
      currentState: current,
      verdict: consensusVerdict,
      verifiedExhibitCount,
      openCriticalEvidenceChallenges,
      openCriticalKillCriteria: openCriticalKillCount,
    });
  };

  return {
    status,
    consensusVerdict,
    synthesis,
    nextLifecycleState,
  } satisfies {
    status: 'COMPLETED' | 'PARTIAL' | 'FAILED';
    consensusVerdict: EvaluationVerdict | null;
    synthesis: PanelSynthesis;
    nextLifecycleState: (current: LifecycleState) => LifecycleState;
  };
}
