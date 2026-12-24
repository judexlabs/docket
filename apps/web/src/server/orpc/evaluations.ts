import {
  ChallengeBasisSchema,
  ChallengeSeveritySchema,
  ChallengeStatusSchema,
  type LifecycleState,
  PanelRoleSchema,
  SignalTypeSchema,
  VerificationStatusSchema,
  canTransitionCase,
  resolveNextStateAfterEvaluation,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { cases, challenges, evaluations, exhibits } from '../../db/schema.ts';
import { runStructuredEvaluation } from '../ai/evaluate.ts';
import { prepareAiExecution } from '../ai/preflight.ts';
import { normalizeByokKey, resolveAiProviderConfig } from '../ai/provider.ts';
import { isFlagEnabled } from '../env.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { assertCaseReadable } from './case-visibility.ts';
import { enforceScopeAndRateLimit, mutationProcedure, publicProcedure } from './context.ts';

export const evaluationsRouter = {
  listByCase: publicProcedure
    .input(z.object({ caseId: z.string().min(1), limit: z.number().int().min(1).optional() }))
    .handler(async ({ input, context }) => {
      await assertCaseReadable(context.db, input.caseId, context.actor);

      const limit = Math.min(50, Math.max(1, input.limit ?? 50));

      return context.db
        .select()
        .from(evaluations)
        .where(eq(evaluations.caseId, input.caseId))
        .orderBy(desc(evaluations.createdAt))
        .limit(limit);
    }),

  trigger: mutationProcedure
    .input(
      z.object({
        caseId: z.string().min(1),
        panelRole: PanelRoleSchema.default('INTAKE_TRIAGE'),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      const [caseRow] = await context.db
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
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const byokApiKey = context.request.headers.get('x-ai-api-key');

      const byokProvider = context.request.headers.get('x-ai-provider');

      const byokModel = context.request.headers.get('x-ai-model');

      const normalizedByok = normalizeByokKey(byokApiKey);

      if (normalizedByok && isFlagEnabled(context.env.ENABLE_AI_EVALUATIONS, true)) {
        const byokCheck = resolveAiProviderConfig(context.env, {
          apiKey: normalizedByok,
          provider: byokProvider,
          model: byokModel,
        });

        if (!byokCheck.enabled && byokCheck.reason === 'INVALID_CONFIG') {
          throw new ORPCError('BAD_REQUEST', {
            message: 'Invalid BYOK provider or model header.',
          });
        }
      }

      await enforceScopeAndRateLimit(context, {
        action: 'eval:persist',
        limit: 20,
        windowSeconds: 86_400,
      });

      const exhibitRows = await context.db
        .select({
          id: exhibits.id,
          signalType: exhibits.signalType,
          sourceUrl: exhibits.sourceUrl,
          excerptText: exhibits.excerptText,
          verificationStatus: exhibits.verificationStatus,
        })
        .from(exhibits)
        .where(eq(exhibits.caseId, input.caseId));

      const challengeRows = await context.db
        .select({
          id: challenges.id,
          basis: challenges.basis,
          riskCode: challenges.riskCode,
          severity: challenges.severity,
          rationale: challenges.rationale,
          status: challenges.status,
        })
        .from(challenges)
        .where(eq(challenges.caseId, input.caseId));

      const prepared = await prepareAiExecution({
        mode: 'evaluate',
        panelRole: input.panelRole,
        env: context.env,
        db: context.db,
        userId: context.actor.user.id,
        byokApiKey,
        byokProvider,
        byokModel,
      });

      if (prepared.kind === 'fallback' && prepared.degradedReason === 'INVALID_BYOK') {
        throw new ORPCError('BAD_REQUEST', {
          message: 'Invalid BYOK provider or model header.',
        });
      }

      const result = await runStructuredEvaluation({
        mode: 'evaluate',
        panelRole: input.panelRole,
        caseData: {
          id: caseRow.id,
          title: caseRow.title,
          oneLiner: caseRow.oneLiner,
          targetPersona: caseRow.targetPersona,
          category: caseRow.category,
          bodyText: caseRow.bodyText,
        },
        exhibits: exhibitRows.map((exhibit) => ({
          id: exhibit.id,
          signalType: SignalTypeSchema.parse(exhibit.signalType),
          sourceUrl: exhibit.sourceUrl,
          excerptText: exhibit.excerptText,
          verificationStatus: VerificationStatusSchema.parse(exhibit.verificationStatus),
        })),
        challenges: challengeRows.map((challenge) => ({
          id: challenge.id,
          basis: ChallengeBasisSchema.parse(challenge.basis),
          riskCode: challenge.riskCode,
          severity: ChallengeSeveritySchema.parse(challenge.severity),
          rationale: challenge.rationale,
          status: ChallengeStatusSchema.parse(challenge.status),
        })),
        env: context.env,
        db: context.db,
        userId: context.actor.user.id,
        byokApiKey,
        byokProvider,
        byokModel,
        prepared,
      });

      const output = result.evaluation;

      if (!output || !result.openuiSpec) {
        throw new ORPCError('INTERNAL_SERVER_ERROR', {
          message: 'Evaluation output was unavailable.',
        });
      }

      const nowMs = Date.now();

      const openuiSpec = JSON.stringify({
        version: result.openuiSpec.version,
        blocks: result.openuiSpec.blocks,
        openuiLang: result.openuiSpec.openuiLang,
      });

      const [inserted] = await context.db
        .insert(evaluations)
        .values({
          id: `evl_${crypto.randomUUID()}`,
          caseId: input.caseId,
          panelRole: output.panelRole,
          modelId: result.modelId,
          verdict: output.verdict,
          scoresJson: JSON.stringify(output.scores),
          killCriteriaJson: JSON.stringify(output.killCriteria),
          evidenceLedgerJson: JSON.stringify(output.evidenceLedger),
          summary: output.summary,
          openuiSpec,
          createdAt: nowMs,
        })
        .returning();

      const postAggregates = await recomputeCaseAggregates(context.db, input.caseId, nowMs);

      if (postAggregates) {
        const currentState = caseRow.lifecycleState as LifecycleState;

        const nextState = resolveNextStateAfterEvaluation({
          currentState,
          verdict: output.verdict,
          verifiedExhibitCount: postAggregates.verifiedExhibitCount,
          openCriticalEvidenceChallenges: postAggregates.openCriticalEvidenceChallenges,
          openCriticalKillCriteria: postAggregates.openCriticalKillCriteria,
        });

        if (nextState !== currentState) {
          const transition = canTransitionCase(currentState, nextState, {
            actor: 'system',
            verifiedExhibitCount: postAggregates.verifiedExhibitCount,
            openCriticalEvidenceChallenges: postAggregates.openCriticalEvidenceChallenges,
            openCriticalKillCriteria: postAggregates.openCriticalKillCriteria,
            hasFatalKillVerdict: output.verdict === 'FATAL_KILL',
            hasChallengedVerdict: output.verdict === 'CHALLENGED',
          });

          if (transition.allowed) {
            await context.db
              .update(cases)
              .set({ lifecycleState: nextState, updatedAt: nowMs })
              .where(and(eq(cases.id, input.caseId), eq(cases.lifecycleState, currentState)));
          }
        }
      }

      return inserted!;
    }),
};
