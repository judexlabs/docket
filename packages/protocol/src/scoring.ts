import type {
  ChallengeBasis,
  ChallengeSeverity,
  ChallengeStatus,
  PrecedentOutcome,
  PrecedentVerificationStatus,
  QualityTier,
  ScoreDimensions,
  VerificationStatus,
} from './schemas.ts';

export const EPOCH_2026 = 1767225600;

const UNVERIFIED_HEAT_PENALTY = 1.92;

const HEAT_TIME_SCALE_SEC = 45000;

const TERMINAL_PRECEDENT_OUTCOMES = new Set<PrecedentOutcome>([
  'SHIPPED_ACTIVE',
  'SHIPPED_PIVOTED',
  'SHUTDOWN_CONFIRMED_KILL',
]);

const KNOWN_PANEL_ROLES = new Set<string>([
  'INTAKE_TRIAGE',
  'DISTRIBUTION_RED_TEAM',
  'MONETIZATION_RED_TEAM',
  'MOAT_RED_TEAM',
]);

function finiteOrZero(value: number) {
  return Number.isFinite(value) ? value : 0;
}

function nonNegativeCount(value: number) {
  const safe = finiteOrZero(value);

  return safe > 0 ? safe : 0;
}

function clamp100(value: number) {
  const safe = finiteOrZero(value);

  if (safe < 0) {
    return 0;
  }

  if (safe > 100) {
    return 100;
  }

  return safe;
}

function clampVoteScore(voteScore: number) {
  const safe = finiteOrZero(voteScore);

  return Math.max(-50, Math.min(200, safe));
}

export function computeHeatScore(input: {
  weightedPoints: number;
  hasVerifiedExhibit: boolean;
  createdAtSec: number;
}) {
  const safePoints = nonNegativeCount(input.weightedPoints);
  const safeCreatedAtSec = Number.isFinite(input.createdAtSec) ? input.createdAtSec : EPOCH_2026;
  const penalty = input.hasVerifiedExhibit ? 0 : UNVERIFIED_HEAT_PENALTY;

  return (
    Math.log10(Math.max(1, safePoints)) +
    (safeCreatedAtSec - EPOCH_2026) / HEAT_TIME_SCALE_SEC -
    penalty
  );
}

export function computeQualityTier(input: {
  verifiedExhibitCount: number;
  evaluationCount: number;
  evidenceChallengeCount: number;
  shippedOrShutdownPrecedentCount: number;
}) {
  const verifiedCount = nonNegativeCount(input.verifiedExhibitCount);
  const evaluationCount = nonNegativeCount(input.evaluationCount);
  const evidenceChallengeCount = nonNegativeCount(input.evidenceChallengeCount);
  const precedentCount = nonNegativeCount(input.shippedOrShutdownPrecedentCount);

  if (precedentCount >= 1) {
    return 'PRECEDENT_BACKED' satisfies QualityTier;
  }

  if (verifiedCount >= 1 && (evaluationCount >= 1 || evidenceChallengeCount >= 1)) {
    return 'STRESS_TESTED' satisfies QualityTier;
  }

  if (verifiedCount >= 1) {
    return 'EVIDENCED' satisfies QualityTier;
  }

  return 'UNVERIFIED' satisfies QualityTier;
}

function aggregateEvaluationDimensions(
  evaluations: ReadonlyArray<{ panelRole: string; scores: ScoreDimensions }>,
) {
  const latestByRole = new Map<string, ScoreDimensions>();

  for (const evaluation of evaluations) {
    if (KNOWN_PANEL_ROLES.has(evaluation.panelRole)) {
      latestByRole.set(evaluation.panelRole, evaluation.scores);
    }
  }

  if (latestByRole.size === 0) {
    return null;
  }

  let evidenceSum = 0;
  let marketSum = 0;
  let moatSum = 0;
  let riskSum = 0;
  let compositeSum = 0;

  for (const score of latestByRole.values()) {
    evidenceSum += clamp100(score.evidenceStrength);

    marketSum += clamp100(score.marketSignal);

    moatSum += clamp100(score.executionMoat);

    riskSum += clamp100(score.survivalRisk);

    compositeSum += clamp100(score.composite);
  }

  const count = latestByRole.size;

  return {
    evidenceStrength: Math.round(evidenceSum / count),
    marketSignal: Math.round(marketSum / count),
    executionMoat: Math.round(moatSum / count),
    survivalRisk: Math.round(riskSum / count),
    composite: Math.round(compositeSum / count),
  };
}

export function computeCaseScores(input: {
  exhibits: ReadonlyArray<{ verificationStatus: VerificationStatus }>;
  challenges: ReadonlyArray<{
    basis: ChallengeBasis;
    severity: ChallengeSeverity;
    status: ChallengeStatus;
  }>;
  evaluations: ReadonlyArray<{ panelRole: string; scores: ScoreDimensions }>;
  precedents: ReadonlyArray<{
    outcome: PrecedentOutcome;
    verificationStatus?: PrecedentVerificationStatus;
  }>;
  voteScore: number;
  createdAtSec?: number;
}) {
  const verifiedExhibitCount = input.exhibits.filter(
    (exhibit) => exhibit.verificationStatus === 'VERIFIED',
  ).length;

  const evidenceChallengeCount = input.challenges.filter(
    (challenge) => challenge.basis === 'EVIDENCE',
  ).length;

  const hypothesisChallengeCount = input.challenges.filter(
    (challenge) => challenge.basis === 'HYPOTHESIS',
  ).length;

  const openCriticalEvidenceChallenges = input.challenges.filter(
    (challenge) =>
      challenge.basis === 'EVIDENCE' &&
      challenge.severity === 'CRITICAL' &&
      challenge.status === 'OPEN',
  ).length;

  const shippedOrShutdownPrecedentCount = input.precedents.filter(
    (precedent) =>
      TERMINAL_PRECEDENT_OUTCOMES.has(precedent.outcome) &&
      (precedent.verificationStatus ?? 'VERIFIED') === 'VERIFIED',
  ).length;

  const clampedVotes = clampVoteScore(input.voteScore);

  const weightedPoints =
    verifiedExhibitCount * 6 +
    evidenceChallengeCount * 4 +
    hypothesisChallengeCount +
    shippedOrShutdownPrecedentCount * 12 +
    clampedVotes;

  const aggregated = aggregateEvaluationDimensions(input.evaluations);

  const evidenceStrength =
    aggregated?.evidenceStrength ?? Math.round(clamp100(verifiedExhibitCount * 25));

  const marketSignal =
    aggregated?.marketSignal ??
    Math.round(clamp100(verifiedExhibitCount * 15 + Math.max(0, clampedVotes) * 3));

  const executionMoat =
    aggregated?.executionMoat ?? Math.round(clamp100(25 + shippedOrShutdownPrecedentCount * 20));

  const survivalRisk =
    aggregated?.survivalRisk ??
    Math.round(clamp100(50 + openCriticalEvidenceChallenges * 15 - verifiedExhibitCount * 5));

  const composite =
    aggregated?.composite ??
    Math.round(
      clamp100((evidenceStrength + marketSignal + executionMoat + (100 - survivalRisk)) / 4),
    );

  const heatScore = computeHeatScore({
    weightedPoints,
    hasVerifiedExhibit: verifiedExhibitCount >= 1,
    createdAtSec: input.createdAtSec ?? EPOCH_2026,
  });

  const qualityTier = computeQualityTier({
    verifiedExhibitCount,
    evaluationCount: input.evaluations.length,
    evidenceChallengeCount,
    shippedOrShutdownPrecedentCount,
  });

  return {
    composite,
    evidenceStrength,
    marketSignal,
    executionMoat,
    survivalRisk,
    heatScore,
    qualityTier,
    weightedPoints,
    verifiedExhibitCount,
    evidenceChallengeCount,
    openCriticalEvidenceChallenges,
    shippedOrShutdownPrecedentCount,
  };
}
