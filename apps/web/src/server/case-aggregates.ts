import {
  type ChallengeBasis,
  type ChallengeSeverity,
  type ChallengeStatus,
  type KillCriterion,
  type PrecedentOutcome,
  type PrecedentVerificationStatus,
  type ScoreDimensions,
  type VerificationStatus,
  computeCaseScores,
} from '@judexlabs/docket-protocol';
import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import {
  caseVotes,
  cases,
  challenges,
  comments,
  evaluations,
  exhibits,
  precedents,
} from '../db/schema.ts';

function parseJsonArray<T>(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);

    return Array.isArray(parsed) ? (parsed as T[]) : ([] as T[]);
  } catch {
    return [] as T[];
  }
}

function parseScores(raw: string) {
  try {
    const parsed = JSON.parse(raw) as Partial<ScoreDimensions>;

    if (
      typeof parsed.evidenceStrength === 'number' &&
      typeof parsed.marketSignal === 'number' &&
      typeof parsed.executionMoat === 'number' &&
      typeof parsed.survivalRisk === 'number' &&
      typeof parsed.composite === 'number'
    ) {
      return parsed as ScoreDimensions;
    }

    return null;
  } catch {
    return null;
  }
}

export function countOpenCriticalKillCriteria(
  evaluationRows: ReadonlyArray<{ panelRole: string; killCriteriaJson: string }>,
) {
  const latestByRole = new Map<string, KillCriterion[]>();

  for (const row of evaluationRows) {
    latestByRole.set(row.panelRole, parseJsonArray<KillCriterion>(row.killCriteriaJson));
  }

  let openCritical = 0;

  for (const criteria of latestByRole.values()) {
    for (const criterion of criteria) {
      if (criterion.severity === 'CRITICAL' && criterion.status === 'OPEN') {
        openCritical += 1;
      }
    }
  }

  return openCritical;
}

export interface CaseAggregates {
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
  openCriticalKillCriteria: number;
  qualityTier: string;
  heatScore: number;
  voteScore: number;
}

export async function readCaseTransitionCounts(db: DocketDb, caseId: string) {
  const [exhibitRows, challengeRows, evaluationRows] = await Promise.all([
    db
      .select({ verificationStatus: exhibits.verificationStatus })
      .from(exhibits)
      .where(eq(exhibits.caseId, caseId)),
    db
      .select({
        basis: challenges.basis,
        severity: challenges.severity,
        status: challenges.status,
      })
      .from(challenges)
      .where(eq(challenges.caseId, caseId)),
    db
      .select({
        panelRole: evaluations.panelRole,
        killCriteriaJson: evaluations.killCriteriaJson,
      })
      .from(evaluations)
      .where(eq(evaluations.caseId, caseId))
      .orderBy(asc(evaluations.createdAt)),
  ]);

  return {
    verifiedExhibitCount: exhibitRows.filter((row) => row.verificationStatus === 'VERIFIED').length,
    openCriticalEvidenceChallenges: challengeRows.filter(
      (row) => row.basis === 'EVIDENCE' && row.severity === 'CRITICAL' && row.status === 'OPEN',
    ).length,
    openCriticalKillCriteria: countOpenCriticalKillCriteria(evaluationRows),
  };
}

export async function recomputeCaseAggregates(db: DocketDb, caseId: string, nowMs = Date.now()) {
  const [caseRow] = await db
    .select({ id: cases.id, createdAt: cases.createdAt })
    .from(cases)
    .where(eq(cases.id, caseId))
    .limit(1);

  if (!caseRow) {
    return null;
  }

  const [exhibitRows, challengeRows, evaluationRows, precedentRows, commentCountRows, voteRows] =
    await Promise.all([
      db
        .select({ verificationStatus: exhibits.verificationStatus })
        .from(exhibits)
        .where(eq(exhibits.caseId, caseId)),
      db
        .select({
          basis: challenges.basis,
          severity: challenges.severity,
          status: challenges.status,
        })
        .from(challenges)
        .where(eq(challenges.caseId, caseId)),
      db
        .select({
          panelRole: evaluations.panelRole,
          scoresJson: evaluations.scoresJson,
          killCriteriaJson: evaluations.killCriteriaJson,
        })
        .from(evaluations)
        .where(eq(evaluations.caseId, caseId))
        .orderBy(asc(evaluations.createdAt)),
      db
        .select({
          outcome: precedents.outcome,
          verificationStatus: precedents.verificationStatus,
        })
        .from(precedents)
        .where(eq(precedents.caseId, caseId)),
      db
        .select({ count: sql<number>`count(*)` })
        .from(comments)
        .where(
          and(eq(comments.caseId, caseId), isNull(comments.deletedAt), isNull(comments.hiddenAt)),
        ),
      db
        .select({ total: sql<number>`coalesce(sum(${caseVotes.value}), 0)` })
        .from(caseVotes)
        .where(eq(caseVotes.caseId, caseId)),
    ]);

  const parsedEvaluations = evaluationRows
    .map((row) => {
      const scores = parseScores(row.scoresJson);

      return scores ? { panelRole: row.panelRole, scores } : null;
    })
    .filter((entry): entry is { panelRole: string; scores: ScoreDimensions } => entry !== null);

  const voteScore = Number(voteRows[0]?.total ?? 0);

  const commentCount = Number(commentCountRows[0]?.count ?? 0);

  const verifiedPrecedentCount = precedentRows.filter(
    (row) => row.verificationStatus === 'VERIFIED',
  ).length;

  const computed = computeCaseScores({
    exhibits: exhibitRows.map((row) => ({
      verificationStatus: row.verificationStatus as VerificationStatus,
    })),
    challenges: challengeRows.map((row) => ({
      basis: row.basis as ChallengeBasis,
      severity: row.severity as ChallengeSeverity,
      status: row.status as ChallengeStatus,
    })),
    evaluations: parsedEvaluations,
    precedents: precedentRows.map((row) => ({
      outcome: row.outcome as PrecedentOutcome,
      verificationStatus: row.verificationStatus as PrecedentVerificationStatus,
    })),
    voteScore,
    createdAtSec: Math.floor(caseRow.createdAt / 1000),
  });

  const openCriticalKillCriteria = countOpenCriticalKillCriteria(evaluationRows);

  await db
    .update(cases)
    .set({
      exhibitCount: exhibitRows.length,
      verifiedExhibitCount: computed.verifiedExhibitCount,
      challengeCount: challengeRows.length,
      commentCount,
      precedentCount: verifiedPrecedentCount,
      voteScore,
      qualityTier: computed.qualityTier,
      scoreComposite: computed.composite,
      scoreEvidence: computed.evidenceStrength,
      scoreMarket: computed.marketSignal,
      scoreMoat: computed.executionMoat,
      scoreRisk: computed.survivalRisk,
      heatScore: computed.heatScore,
      updatedAt: nowMs,
    })
    .where(eq(cases.id, caseId));

  return {
    verifiedExhibitCount: computed.verifiedExhibitCount,
    openCriticalEvidenceChallenges: computed.openCriticalEvidenceChallenges,
    openCriticalKillCriteria,
    qualityTier: computed.qualityTier,
    heatScore: computed.heatScore,
    voteScore,
  } satisfies CaseAggregates;
}
