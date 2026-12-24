import {
  ChallengeBasisSchema,
  ChallengeSeveritySchema,
  ChallengeStatusSchema,
  type EvaluationOutput,
  EvaluationOutputSchema,
  type LifecycleState,
  type PanelRole,
  PanelSynthesisSchema,
  SignalTypeSchema,
  VerificationStatusSchema,
  canTransitionCase,
  synthesizePanelRun,
} from '@judexlabs/docket-protocol';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { DocketDb } from '../../db/index.ts';
import { cases, challenges, evaluations, exhibits, panelRuns } from '../../db/schema.ts';
import type { EvaluationResult } from '../ai/evaluate.ts';
import type {
  HeuristicCaseInput,
  HeuristicChallengeInput,
  HeuristicExhibitInput,
} from '../ai/heuristic.ts';
import { countOpenCriticalKillCriteria, recomputeCaseAggregates } from '../case-aggregates.ts';

export const PANEL_SEAT_ROLES = [
  'INTAKE_TRIAGE',
  'DISTRIBUTION_RED_TEAM',
  'MONETIZATION_RED_TEAM',
  'MOAT_RED_TEAM',
] as const satisfies readonly PanelRole[];

export interface PanelReviewParams {
  runId: string;
  caseId: string;
  userId: string;
}

interface PanelCaseSnapshot {
  caseData: HeuristicCaseInput;
  lifecycleState: LifecycleState;
  exhibits: HeuristicExhibitInput[];
  challenges: HeuristicChallengeInput[];
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
}

export function buildEvaluationRow(input: {
  id: string;
  caseId: string;
  panelRunId: string;
  result: EvaluationResult;
  createdAt: number;
}) {
  const output = input.result.evaluation;

  const spec = input.result.openuiSpec;

  if (!output || !spec) {
    throw new Error('Structured evaluation output or OpenUI spec was unavailable.');
  }

  return {
    id: input.id,
    caseId: input.caseId,
    panelRole: output.panelRole,
    modelId: input.result.modelId,
    verdict: output.verdict,
    scoresJson: JSON.stringify(output.scores),
    killCriteriaJson: JSON.stringify(output.killCriteria),
    evidenceLedgerJson: JSON.stringify(output.evidenceLedger),
    summary: output.summary,
    openuiSpec: JSON.stringify({
      version: spec.version,
      blocks: spec.blocks,
      openuiLang: spec.openuiLang,
    }),
    panelRunId: input.panelRunId,
    createdAt: input.createdAt,
  };
}

export function parseEvaluationOutput(row: {
  panelRole: string;
  verdict: string;
  summary: string;
  scoresJson: string;
  killCriteriaJson: string;
  evidenceLedgerJson: string;
}) {
  try {
    return EvaluationOutputSchema.parse({
      panelRole: row.panelRole,
      verdict: row.verdict,
      summary: row.summary,
      scores: JSON.parse(row.scoresJson),
      killCriteria: JSON.parse(row.killCriteriaJson),
      evidenceLedger: JSON.parse(row.evidenceLedgerJson),
    });
  } catch {
    return null;
  }
}

export async function loadPanelCaseSnapshot(db: DocketDb, caseId: string) {
  const [caseRow] = await db
    .select({
      id: cases.id,
      title: cases.title,
      oneLiner: cases.oneLiner,
      targetPersona: cases.targetPersona,
      category: cases.category,
      bodyText: cases.bodyText,
      lifecycleState: cases.lifecycleState,
    })
    .from(cases)
    .where(and(eq(cases.id, caseId), isNull(cases.deletedAt)))
    .limit(1);

  if (!caseRow) {
    return null;
  }

  const [exhibitRows, challengeRows] = await Promise.all([
    db
      .select({
        id: exhibits.id,
        signalType: exhibits.signalType,
        sourceUrl: exhibits.sourceUrl,
        excerptText: exhibits.excerptText,
        verificationStatus: exhibits.verificationStatus,
      })
      .from(exhibits)
      .where(eq(exhibits.caseId, caseId)),
    db
      .select({
        id: challenges.id,
        basis: challenges.basis,
        riskCode: challenges.riskCode,
        severity: challenges.severity,
        rationale: challenges.rationale,
        status: challenges.status,
      })
      .from(challenges)
      .where(eq(challenges.caseId, caseId)),
  ]);

  const parsedExhibits = exhibitRows.map((exhibit) => ({
    id: exhibit.id,
    signalType: SignalTypeSchema.parse(exhibit.signalType),
    sourceUrl: exhibit.sourceUrl,
    excerptText: exhibit.excerptText,
    verificationStatus: VerificationStatusSchema.parse(exhibit.verificationStatus),
  }));

  const parsedChallenges = challengeRows.map((challenge) => ({
    id: challenge.id,
    basis: ChallengeBasisSchema.parse(challenge.basis),
    riskCode: challenge.riskCode,
    severity: ChallengeSeveritySchema.parse(challenge.severity),
    rationale: challenge.rationale,
    status: ChallengeStatusSchema.parse(challenge.status),
  }));

  return {
    caseData: {
      id: caseRow.id,
      title: caseRow.title,
      oneLiner: caseRow.oneLiner,
      targetPersona: caseRow.targetPersona,
      category: caseRow.category,
      bodyText: caseRow.bodyText,
    },
    lifecycleState: caseRow.lifecycleState as LifecycleState,
    exhibits: parsedExhibits,
    challenges: parsedChallenges,
    verifiedExhibitCount: parsedExhibits.filter((item) => item.verificationStatus === 'VERIFIED')
      .length,
    openCriticalEvidenceChallenges: parsedChallenges.filter(
      (item) => item.basis === 'EVIDENCE' && item.severity === 'CRITICAL' && item.status === 'OPEN',
    ).length,
  } satisfies PanelCaseSnapshot;
}

export async function finalizePanelRun(
  db: DocketDb,
  input: {
    runId: string;
    caseId: string;
    currentState: LifecycleState;
    seats: ReadonlyArray<EvaluationOutput>;
    evaluationIds: ReadonlyArray<string>;
    verifiedExhibitCount: number;
    openCriticalEvidenceChallenges: number;
    errorMessage?: string | null;
    nowMs?: number;
    atomicInsert?: {
      triggeredBy: string;
      createdAt: number;
      rows: ReadonlyArray<ReturnType<typeof buildEvaluationRow>>;
    };
  },
) {
  const nowMs = input.nowMs ?? Date.now();

  const synthesized = synthesizePanelRun({
    seats: input.seats,
    seatsTotal: PANEL_SEAT_ROLES.length,
    verifiedExhibitCount: input.verifiedExhibitCount,
    openCriticalEvidenceChallenges: input.openCriticalEvidenceChallenges,
  });

  const panelOpenCriticalKillCount = synthesized.synthesis.topKillCriteria.filter(
    (criterion) =>
      criterion.severity === 'CRITICAL' &&
      (criterion.status === 'OPEN' || criterion.status === 'CONFIRMED_FATAL'),
  ).length;

  const existingEvalRows = await db
    .select({
      panelRole: evaluations.panelRole,
      killCriteriaJson: evaluations.killCriteriaJson,
    })
    .from(evaluations)
    .where(eq(evaluations.caseId, input.caseId))
    .orderBy(asc(evaluations.createdAt));

  const effectiveEvalRows = input.atomicInsert
    ? [
        ...existingEvalRows,
        ...input.atomicInsert.rows.map((row) => ({
          panelRole: row.panelRole,
          killCriteriaJson: row.killCriteriaJson,
        })),
      ]
    : existingEvalRows;

  const preCombinedCriticalKill = Math.max(
    panelOpenCriticalKillCount,
    countOpenCriticalKillCriteria(effectiveEvalRows),
  );

  const blockedByExternalCriticalKill =
    synthesized.status === 'COMPLETED' &&
    synthesized.consensusVerdict === 'VIABLE' &&
    preCombinedCriticalKill > panelOpenCriticalKillCount;

  const consensusVerdict = blockedByExternalCriticalKill
    ? ('NEEDS_EVIDENCE' as const)
    : synthesized.consensusVerdict;

  const synthesis = blockedByExternalCriticalKill
    ? PanelSynthesisSchema.parse({
        ...synthesized.synthesis,
        consensusPoints: synthesized.synthesis.consensusPoints.filter(
          (point) => !point.toLowerCase().includes('no open critical blockers'),
        ),
        dissentPoints: [
          ...synthesized.synthesis.dissentPoints,
          {
            topic: 'Persisted critical kill criteria',
            summary: `Promotion to VIABLE blocked by ${preCombinedCriticalKill} open critical kill criterion/criteria in persisted evaluations; consensus verdict adjusted to NEEDS_EVIDENCE.`,
            fatalDissent: false,
            roles: [],
          },
        ],
      })
    : synthesized.synthesis;

  const panelPatch = {
    status: synthesized.status,
    seatsCompleted: synthesis.seatsCompleted,
    seatsTotal: PANEL_SEAT_ROLES.length,
    evaluationIdsJson: JSON.stringify(input.evaluationIds),
    consensusVerdict,
    synthesisJson: JSON.stringify(synthesis),
    errorMessage: input.errorMessage ? input.errorMessage.slice(0, 400) : null,
    completedAt: nowMs,
  };

  let persistedRun: typeof panelRuns.$inferSelect | undefined;

  if (input.atomicInsert) {
    const runInsert = db
      .insert(panelRuns)
      .values({
        id: input.runId,
        caseId: input.caseId,
        triggeredBy: input.atomicInsert.triggeredBy,
        createdAt: input.atomicInsert.createdAt,
        ...panelPatch,
      })
      .returning();

    const evalInserts = input.atomicInsert.rows.map((row) => db.insert(evaluations).values(row));

    const batchResults =
      evalInserts.length > 0
        ? await db.batch([runInsert, ...evalInserts])
        : await db.batch([runInsert]);

    const firstResult = batchResults[0] as Array<typeof panelRuns.$inferSelect> | undefined;

    persistedRun = firstResult?.[0];
  } else {
    const [updated] = await db
      .update(panelRuns)
      .set(panelPatch)
      .where(eq(panelRuns.id, input.runId))
      .returning();

    persistedRun = updated;
  }

  let finalLifecycleState = input.currentState;

  if (synthesized.status !== 'FAILED') {
    const postAggregates = await recomputeCaseAggregates(db, input.caseId, nowMs);

    if (
      postAggregates &&
      input.currentState !== 'PRECEDENT' &&
      input.currentState !== 'DISMISSED'
    ) {
      const combinedCriticalKill = Math.max(
        preCombinedCriticalKill,
        postAggregates.openCriticalKillCriteria,
      );

      let nextState = synthesized.nextLifecycleState(input.currentState);

      if (
        synthesized.status === 'COMPLETED' &&
        nextState === 'VIABLE' &&
        (combinedCriticalKill > 0 || postAggregates.openCriticalEvidenceChallenges > 0)
      ) {
        nextState = 'CHALLENGED';
      }

      if (nextState !== input.currentState) {
        const hasChallenged =
          consensusVerdict === 'CHALLENGED' ||
          (synthesized.status === 'PARTIAL' &&
            (synthesis.verdictCounts.FATAL_KILL > 0 || synthesis.verdictCounts.CHALLENGED > 0));

        const transition = canTransitionCase(input.currentState, nextState, {
          actor: 'system',
          verifiedExhibitCount: postAggregates.verifiedExhibitCount,
          openCriticalEvidenceChallenges: postAggregates.openCriticalEvidenceChallenges,
          openCriticalKillCriteria: combinedCriticalKill,
          hasFatalKillVerdict:
            synthesized.status === 'COMPLETED' && consensusVerdict === 'FATAL_KILL',
          hasChallengedVerdict: hasChallenged,
        });

        if (transition.allowed) {
          const [updatedCase] = await db
            .update(cases)
            .set({ lifecycleState: nextState, updatedAt: nowMs })
            .where(and(eq(cases.id, input.caseId), eq(cases.lifecycleState, input.currentState)))
            .returning({ lifecycleState: cases.lifecycleState });

          if (updatedCase) {
            finalLifecycleState = updatedCase.lifecycleState as LifecycleState;
          } else {
            const [liveCase] = await db
              .select({ lifecycleState: cases.lifecycleState })
              .from(cases)
              .where(eq(cases.id, input.caseId))
              .limit(1);

            if (liveCase) {
              finalLifecycleState = liveCase.lifecycleState as LifecycleState;
            }
          }
        }
      }
    }
  }

  return {
    run: persistedRun ?? {
      id: input.runId,
      caseId: input.caseId,
      triggeredBy: input.atomicInsert?.triggeredBy ?? '',
      createdAt: input.atomicInsert?.createdAt ?? nowMs,
      ...panelPatch,
    },
    status: synthesized.status,
    consensusVerdict,
    synthesis,
    lifecycleState: finalLifecycleState,
  };
}
