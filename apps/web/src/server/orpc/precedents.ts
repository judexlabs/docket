import {
  type LifecycleState,
  PrecedentInputSchema,
  canTransitionCase,
  resolveNextStateAfterPrecedent,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, getTableColumns, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { cases, precedents, user } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { assertCaseReadable } from './case-visibility.ts';
import { enforceScopeAndRateLimit, mutationProcedure, publicProcedure } from './context.ts';

export const precedentsRouter = {
  listByCase: publicProcedure
    .input(z.object({ caseId: z.string().min(1), limit: z.number().int().min(1).optional() }))
    .handler(async ({ input, context }) => {
      await assertCaseReadable(context.db, input.caseId, context.actor);

      const limit = Math.min(50, Math.max(1, input.limit ?? 50));

      return context.db
        .select({
          ...getTableColumns(precedents),
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(precedents)
        .innerJoin(user, eq(precedents.authorId, user.id))
        .where(eq(precedents.caseId, input.caseId))
        .orderBy(desc(precedents.createdAt))
        .limit(limit);
    }),

  add: mutationProcedure
    .input(PrecedentInputSchema.extend({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'precedent:add',
        limit: 10,
        windowSeconds: 3600,
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      const [caseRow] = await context.db
        .select({ id: cases.id, lifecycleState: cases.lifecycleState })
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const nowMs = Date.now();

      const [inserted] = await context.db
        .insert(precedents)
        .values({
          id: `prc_${crypto.randomUUID()}`,
          caseId: input.caseId,
          authorId: context.actor.user.id,
          name: stripInvisibleAndComments(input.name).trim(),
          repoUrl: input.repoUrl ?? null,
          liveUrl: input.liveUrl ?? null,
          outcome: input.outcome,
          summary: stripInvisibleAndComments(input.summary).trim(),
          createdAt: nowMs,
        })
        .returning();

      const aggregates = await recomputeCaseAggregates(context.db, input.caseId, nowMs);

      const isModOrAdmin = context.actor.user.role === 'mod' || context.actor.user.role === 'admin';

      if (isModOrAdmin) {
        const currentState = caseRow.lifecycleState as LifecycleState;

        const nextState = resolveNextStateAfterPrecedent(currentState, input.outcome);

        if (nextState !== currentState && aggregates) {
          const transition = canTransitionCase(currentState, nextState, {
            actor: 'system',
            verifiedExhibitCount: aggregates.verifiedExhibitCount,
            openCriticalEvidenceChallenges: aggregates.openCriticalEvidenceChallenges,
            openCriticalKillCriteria: aggregates.openCriticalKillCriteria,
            precedentOutcome: input.outcome,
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
