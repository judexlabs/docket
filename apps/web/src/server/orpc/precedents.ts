import {
  type LifecycleState,
  PrecedentInputSchema,
  type PrecedentOutcome,
  canTransitionCase,
  resolveNextStateAfterPrecedent,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, getTableColumns, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import type { DocketDb } from '../../db/index.ts';
import { cases, precedents, user } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { awardPrecedentVerifiedReputation } from '../reputation.ts';
import { assertCaseReadable } from './case-visibility.ts';
import {
  enforceScopeAndRateLimit,
  mutationProcedure,
  publicProcedure,
  requireModOrAdmin,
} from './context.ts';
import { requireFirstRow } from './db-helpers.ts';

async function finalizeVerifiedPrecedent(
  db: DocketDb,
  input: {
    precedentId: string;
    caseId: string;
    authorId: string;
    outcome: PrecedentOutcome;
    currentLifecycleState: LifecycleState;
    nowMs: number;
  },
) {
  const aggregates = await recomputeCaseAggregates(db, input.caseId, input.nowMs);

  const nextState = resolveNextStateAfterPrecedent(input.currentLifecycleState, input.outcome);

  if (nextState !== input.currentLifecycleState && aggregates) {
    const transition = canTransitionCase(input.currentLifecycleState, nextState, {
      actor: 'system',
      verifiedExhibitCount: aggregates.verifiedExhibitCount,
      openCriticalEvidenceChallenges: aggregates.openCriticalEvidenceChallenges,
      openCriticalKillCriteria: aggregates.openCriticalKillCriteria,
      precedentOutcome: input.outcome,
    });

    if (transition.allowed) {
      await db
        .update(cases)
        .set({ lifecycleState: nextState, updatedAt: input.nowMs })
        .where(
          and(eq(cases.id, input.caseId), eq(cases.lifecycleState, input.currentLifecycleState)),
        );
    }
  }

  await awardPrecedentVerifiedReputation(db, {
    precedentId: input.precedentId,
    authorId: input.authorId,
    outcome: input.outcome,
    nowMs: input.nowMs,
  });
}

export const precedentsRouter = {
  listByCase: publicProcedure
    .input(z.object({ caseId: z.string().min(1), limit: z.number().int().min(1).optional() }))
    .handler(async ({ input, context }) => {
      await assertCaseReadable(context.db, input.caseId, context.actor);

      const limit = Math.min(50, Math.max(1, input.limit ?? 50));

      const isModOrAdmin =
        context.actor?.user.role === 'mod' || context.actor?.user.role === 'admin';

      const visibilityClause = isModOrAdmin
        ? eq(precedents.caseId, input.caseId)
        : context.actor
          ? and(
              eq(precedents.caseId, input.caseId),
              or(
                ne(precedents.verificationStatus, 'REJECTED'),
                eq(precedents.authorId, context.actor.user.id),
              ),
            )
          : and(eq(precedents.caseId, input.caseId), ne(precedents.verificationStatus, 'REJECTED'));

      return context.db
        .select({
          ...getTableColumns(precedents),
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(precedents)
        .innerJoin(user, eq(precedents.authorId, user.id))
        .where(visibilityClause)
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

      const isModOrAdmin = context.actor.user.role === 'mod' || context.actor.user.role === 'admin';

      const insertedRows = await context.db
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
          verificationStatus: isModOrAdmin ? 'VERIFIED' : 'PENDING',
          verifiedBy: isModOrAdmin ? context.actor.user.id : null,
          verifiedAt: isModOrAdmin ? nowMs : null,
          createdAt: nowMs,
        })
        .returning();

      const inserted = requireFirstRow(insertedRows, 'precedent');

      if (isModOrAdmin) {
        await finalizeVerifiedPrecedent(context.db, {
          precedentId: inserted.id,
          caseId: input.caseId,
          authorId: inserted.authorId,
          outcome: input.outcome,
          currentLifecycleState: caseRow.lifecycleState as LifecycleState,
          nowMs,
        });
      }

      return inserted;
    }),

  verify: mutationProcedure
    .input(
      z.object({
        precedentId: z.string().min(1),
        status: z.enum(['VERIFIED', 'REJECTED']),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const [existing] = await context.db
        .select()
        .from(precedents)
        .where(eq(precedents.id, input.precedentId))
        .limit(1);

      if (!existing) {
        throw new ORPCError('NOT_FOUND', { message: 'Precedent not found.' });
      }

      if (existing.verificationStatus === 'VERIFIED') {
        throw new ORPCError('CONFLICT', {
          message: 'Verified precedents cannot be re-verified or rejected directly.',
        });
      }

      const [caseRow] = await context.db
        .select({ id: cases.id, lifecycleState: cases.lifecycleState })
        .from(cases)
        .where(and(eq(cases.id, existing.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(precedents)
        .set({
          verificationStatus: input.status,
          verifiedBy: context.actor.user.id,
          verifiedAt: nowMs,
        })
        .where(
          and(
            eq(precedents.id, existing.id),
            eq(precedents.verificationStatus, existing.verificationStatus),
            ne(precedents.verificationStatus, 'VERIFIED'),
          ),
        )
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Precedent verification status changed concurrently.',
        });
      }

      if (input.status === 'VERIFIED') {
        await finalizeVerifiedPrecedent(context.db, {
          precedentId: updated.id,
          caseId: updated.caseId,
          authorId: updated.authorId,
          outcome: updated.outcome as PrecedentOutcome,
          currentLifecycleState: caseRow.lifecycleState as LifecycleState,
          nowMs,
        });
      } else {
        await recomputeCaseAggregates(context.db, updated.caseId, nowMs);
      }

      return updated;
    }),
};
