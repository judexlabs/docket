import type { EvaluationOutput } from '@judexlabs/docket-protocol';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { type DocketDb, createDb } from '../../db/index.ts';
import { evaluations, panelRuns } from '../../db/schema.ts';
import { runStructuredEvaluation } from '../ai/evaluate.ts';
import {
  type ResolvedAiModel,
  createAiLanguageModel,
  redactSecret,
  resolveAiProviderConfig,
} from '../ai/provider.ts';
import { type AiTier, type ByokOptions, resolveAiTier } from '../ai/rubrics.ts';
import type { DocketEnv } from '../env.ts';
import {
  PANEL_SEAT_ROLES,
  type PanelReviewParams,
  buildEvaluationRow,
  finalizePanelRun,
  loadPanelCaseSnapshot,
  parseEvaluationOutput,
} from './snapshot.ts';

export { PANEL_SEAT_ROLES, finalizePanelRun, loadPanelCaseSnapshot };

export type { PanelReviewParams };

interface WorkflowStepRunner {
  do<T>(
    name: string,
    options: {
      retries?: {
        limit: number;
        delay: `${number} seconds`;
        backoff: 'constant' | 'linear' | 'exponential';
      };
    },
    callback: () => Promise<T>,
  ): Promise<T>;
}

interface ModelFactoryOpt {
  modelFactory?: (
    env: DocketEnv,
    byok?: ByokOptions | string | null,
    tier?: AiTier,
  ) => ResolvedAiModel | null;
}

export async function executeHeuristicPanelFallback(
  db: DocketDb,
  input: {
    runId: string;
    caseId: string;
    userId: string;
    env: DocketEnv;
    snapshot: NonNullable<Awaited<ReturnType<typeof loadPanelCaseSnapshot>>>;
    degradedReason: 'DISABLED' | 'NO_API_KEY' | 'DAILY_BUDGET_EXHAUSTED';
    nowMs?: number;
  },
) {
  const nowMs = input.nowMs ?? Date.now();

  const rows: Array<ReturnType<typeof buildEvaluationRow>> = [];

  const seatOutputs: EvaluationOutput[] = [];

  for (const role of PANEL_SEAT_ROLES) {
    const tier = resolveAiTier('evaluate', role);

    const result = await runStructuredEvaluation({
      mode: 'evaluate',
      panelRole: role,
      caseData: input.snapshot.caseData,
      exhibits: input.snapshot.exhibits,
      challenges: input.snapshot.challenges,
      env: input.env,
      db,
      userId: input.userId,
      prepared: {
        kind: 'fallback',
        degradedReason: input.degradedReason,
        tier,
        secretsToRedact: [],
      },
    });

    if (result.evaluation) {
      rows.push(
        buildEvaluationRow({
          id: `evl_${input.runId}_${role.toLowerCase()}`,
          caseId: input.caseId,
          panelRunId: input.runId,
          result,
          createdAt: nowMs,
        }),
      );

      seatOutputs.push(result.evaluation);
    }
  }

  const finalized = await finalizePanelRun(db, {
    runId: input.runId,
    caseId: input.caseId,
    currentState: input.snapshot.lifecycleState,
    seats: seatOutputs,
    evaluationIds: rows.map((row) => row.id),
    verifiedExhibitCount: input.snapshot.verifiedExhibitCount,
    openCriticalEvidenceChallenges: input.snapshot.openCriticalEvidenceChallenges,
    nowMs,
    atomicInsert: {
      triggeredBy: input.userId,
      createdAt: nowMs,
      rows,
    },
  });

  return finalized.run;
}

export async function executePanelWorkflowSteps(
  env: DocketEnv,
  params: PanelReviewParams,
  step: WorkflowStepRunner,
  opts?: ModelFactoryOpt,
) {
  const secretsToRedact = [env.AI_API_KEY, env.AI_FAST_API_KEY, env.AI_PANEL_API_KEY];

  const snapshot = await step.do(
    'load-snapshot',
    { retries: { limit: 1, delay: '2 seconds', backoff: 'constant' } },
    async () => {
      const db = createDb(env.DB);

      await db
        .update(panelRuns)
        .set({ status: 'RUNNING' })
        .where(
          and(eq(panelRuns.id, params.runId), inArray(panelRuns.status, ['QUEUED', 'RUNNING'])),
        );

      const loaded = await loadPanelCaseSnapshot(db, params.caseId);

      if (!loaded) {
        await db
          .update(panelRuns)
          .set({
            status: 'FAILED',
            errorMessage: 'Case not found or deleted.',
            completedAt: Date.now(),
          })
          .where(eq(panelRuns.id, params.runId));
      }

      return loaded;
    },
  );

  if (!snapshot) {
    return { status: 'FAILED' as const, seatsCompleted: 0, consensusVerdict: null };
  }

  const seatErrors: string[] = [];

  for (const role of PANEL_SEAT_ROLES) {
    try {
      await step.do(
        `seat-${role.toLowerCase()}`,
        { retries: { limit: 1, delay: '3 seconds', backoff: 'constant' } },
        async () => {
          const db = createDb(env.DB);

          const [existing] = await db
            .select({ id: evaluations.id })
            .from(evaluations)
            .where(and(eq(evaluations.panelRunId, params.runId), eq(evaluations.panelRole, role)))
            .limit(1);

          if (existing) {
            return { evaluationId: existing.id };
          }

          const tier = resolveAiTier('evaluate', role);

          const config = resolveAiProviderConfig(env, null, tier);

          if (!config.enabled) {
            throw new Error(`Seat ${role} provider unavailable: ${config.reason}.`);
          }

          const factory = opts?.modelFactory ?? createAiLanguageModel;

          const resolvedModel = factory(env, null, tier);

          if (!resolvedModel) {
            throw new Error(`Seat ${role} model could not be initialized.`);
          }

          const result = await runStructuredEvaluation({
            mode: 'evaluate',
            panelRole: role,
            caseData: snapshot.caseData,
            exhibits: snapshot.exhibits,
            challenges: snapshot.challenges,
            env,
            db,
            userId: params.userId,
            prepared: { kind: 'model', resolvedModel, tier, secretsToRedact },
            modelFactory: opts?.modelFactory,
            onWarning: () => undefined,
          });

          if (result.degraded || !result.evaluation || !result.openuiSpec) {
            throw new Error(
              `Seat ${role} evaluation failed: ${result.degradedReason ?? 'PROVIDER_ERROR'}.`,
            );
          }

          const evaluationId = `evl_${params.runId}_${role.toLowerCase()}`;

          await db
            .insert(evaluations)
            .values(
              buildEvaluationRow({
                id: evaluationId,
                caseId: params.caseId,
                panelRunId: params.runId,
                result,
                createdAt: Date.now(),
              }),
            )
            .onConflictDoNothing();

          const currentEvals = await db
            .select({ id: evaluations.id })
            .from(evaluations)
            .where(eq(evaluations.panelRunId, params.runId))
            .orderBy(desc(evaluations.createdAt));

          await db
            .update(panelRuns)
            .set({
              seatsCompleted: currentEvals.length,
              evaluationIdsJson: JSON.stringify(currentEvals.map((row) => row.id)),
            })
            .where(eq(panelRuns.id, params.runId));

          return { evaluationId };
        },
      );
    } catch (error) {
      const raw = error instanceof Error ? error.message : 'Seat execution failed.';

      seatErrors.push(`${role}: ${redactSecret(raw, secretsToRedact).slice(0, 120)}`);
    }
  }

  return step.do(
    'synthesize-panel',
    { retries: { limit: 1, delay: '2 seconds', backoff: 'constant' } },
    async () => {
      const db = createDb(env.DB);

      const latestSnapshot = (await loadPanelCaseSnapshot(db, params.caseId)) ?? snapshot;

      const persistedRows = await db
        .select({
          id: evaluations.id,
          panelRole: evaluations.panelRole,
          verdict: evaluations.verdict,
          summary: evaluations.summary,
          scoresJson: evaluations.scoresJson,
          killCriteriaJson: evaluations.killCriteriaJson,
          evidenceLedgerJson: evaluations.evidenceLedgerJson,
        })
        .from(evaluations)
        .where(eq(evaluations.panelRunId, params.runId));

      const seatOutputs = persistedRows
        .map((row) => parseEvaluationOutput(row))
        .filter((item): item is EvaluationOutput => item !== null);

      const finalized = await finalizePanelRun(db, {
        runId: params.runId,
        caseId: params.caseId,
        currentState: latestSnapshot.lifecycleState,
        seats: seatOutputs,
        evaluationIds: persistedRows.map((row) => row.id),
        verifiedExhibitCount: latestSnapshot.verifiedExhibitCount,
        openCriticalEvidenceChallenges: latestSnapshot.openCriticalEvidenceChallenges,
        errorMessage: seatErrors.length > 0 ? seatErrors.join('; ') : null,
      });

      return {
        status: finalized.status,
        seatsCompleted: finalized.synthesis.seatsCompleted,
        consensusVerdict: finalized.consensusVerdict,
      };
    },
  );
}
