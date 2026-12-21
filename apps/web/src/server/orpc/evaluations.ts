import {
  EvaluationOutputSchema,
  type LifecycleState,
  type PanelRole,
  PanelRoleSchema,
  canTransitionCase,
  resolveNextStateAfterEvaluation,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { cases, evaluations, exhibits } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { assertCaseReadable } from './case-visibility.ts';
import { enforceScopeAndRateLimit, mutationProcedure, publicProcedure } from './context.ts';

function buildDeterministicHeuristicEvaluation(input: {
  panelRole: PanelRole;
  verifiedExhibitIds: string[];
  openCriticalEvidenceChallenges: number;
}) {
  const verifiedCount = input.verifiedExhibitIds.length;

  const hasVerified = verifiedCount >= 1;

  const hasCriticalChallenge = input.openCriticalEvidenceChallenges > 0;

  const verdict = hasCriticalChallenge ? 'CHALLENGED' : hasVerified ? 'VIABLE' : 'NEEDS_EVIDENCE';

  const evidenceStrength = Math.min(100, verifiedCount * 35);

  const marketSignal = hasVerified ? 60 : 25;

  const executionMoat = 45;

  const survivalRisk = hasCriticalChallenge ? 75 : hasVerified ? 40 : 70;

  const composite = Math.round(
    (evidenceStrength + marketSignal + executionMoat + (100 - survivalRisk)) / 4,
  );

  const killCriteria = hasVerified
    ? [
        {
          code: `${input.panelRole}_DISTRIBUTION_CHECK`,
          severity: 'HIGH' as const,
          statement: 'Verify repeatable organic acquisition before expanding implementation scope.',
          status: 'OPEN' as const,
        },
      ]
    : [
        {
          code: 'NO_VERIFIED_EXHIBIT',
          severity: 'CRITICAL' as const,
          statement: 'At least one external exhibit must be verified before advancing to VIABLE.',
          status: 'OPEN' as const,
        },
      ];

  const evidenceLedger = hasVerified
    ? [
        {
          tier: 'INFERENCE' as const,
          claim: `${verifiedCount} verified exhibit(s) anchor the initial problem claim.`,
          linkedExhibitIds: input.verifiedExhibitIds,
        },
      ]
    : [
        {
          tier: 'UNSUPPORTED' as const,
          claim: 'No verified external exhibits are attached yet.',
          linkedExhibitIds: [],
        },
      ];

  return EvaluationOutputSchema.parse({
    panelRole: input.panelRole,
    verdict,
    summary: hasCriticalChallenge
      ? 'Heuristic triage flagged open critical evidence challenges requiring resolution.'
      : hasVerified
        ? 'Heuristic triage found verified external evidence with no open critical blockers.'
        : 'Heuristic triage requires at least one verified external exhibit before promotion.',
    scores: {
      evidenceStrength,
      marketSignal,
      executionMoat,
      survivalRisk,
      composite,
    },
    killCriteria,
    evidenceLedger,
  });
}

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
        action: 'eval:trigger',
        limit: 10,
        windowSeconds: 86_400,
      });

      const [caseRow] = await context.db
        .select({ id: cases.id, lifecycleState: cases.lifecycleState })
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const preAggregates = await recomputeCaseAggregates(context.db, input.caseId);

      const verifiedExhibits = await context.db
        .select({ id: exhibits.id })
        .from(exhibits)
        .where(and(eq(exhibits.caseId, input.caseId), eq(exhibits.verificationStatus, 'VERIFIED')));

      const output = buildDeterministicHeuristicEvaluation({
        panelRole: input.panelRole,
        verifiedExhibitIds: verifiedExhibits.map((row) => row.id),
        openCriticalEvidenceChallenges: preAggregates?.openCriticalEvidenceChallenges ?? 0,
      });

      const nowMs = Date.now();

      const openuiSpec = `VerdictBanner(verdict="${output.verdict}", role="${output.panelRole}", composite=${output.scores.composite})`;

      const [inserted] = await context.db
        .insert(evaluations)
        .values({
          id: `evl_${crypto.randomUUID()}`,
          caseId: input.caseId,
          panelRole: output.panelRole,
          modelId: 'heuristic-stub-v1',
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
