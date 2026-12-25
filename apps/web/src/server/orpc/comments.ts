import { sanitizeTiptapDoc } from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, getTableColumns, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { comments, user } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { assertCaseReadable } from './case-visibility.ts';
import {
  enforceScopeAndRateLimit,
  mutationProcedure,
  publicProcedure,
  requireModOrAdmin,
} from './context.ts';
import { requireFirstRow } from './db-helpers.ts';

export const commentsRouter = {
  listByCase: publicProcedure
    .input(z.object({ caseId: z.string().min(1), limit: z.number().int().min(1).optional() }))
    .handler(async ({ input, context }) => {
      await assertCaseReadable(context.db, input.caseId, context.actor);

      const limit = Math.min(50, Math.max(1, input.limit ?? 50));

      return context.db
        .select({
          ...getTableColumns(comments),
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(comments)
        .innerJoin(user, eq(comments.authorId, user.id))
        .where(
          and(
            eq(comments.caseId, input.caseId),
            isNull(comments.deletedAt),
            isNull(comments.hiddenAt),
          ),
        )
        .orderBy(asc(comments.createdAt))
        .limit(limit);
    }),

  add: mutationProcedure
    .input(
      z.object({
        caseId: z.string().min(1),
        parentId: z.string().min(1).optional(),
        bodyJson: z.record(z.string(), z.unknown()),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'comment:add',
        limit: 30,
        windowSeconds: 3600,
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      if (input.parentId) {
        const [parent] = await context.db
          .select({ id: comments.id, caseId: comments.caseId, parentId: comments.parentId })
          .from(comments)
          .where(and(eq(comments.id, input.parentId), isNull(comments.deletedAt)))
          .limit(1);

        if (!parent || parent.caseId !== input.caseId) {
          throw new ORPCError('BAD_REQUEST', {
            message: 'Parent comment does not exist on this case.',
          });
        }

        if (parent.parentId !== null) {
          throw new ORPCError('BAD_REQUEST', {
            message: 'Only one level of nested comment replies is permitted.',
          });
        }
      }

      const sanitized = sanitizeTiptapDoc(input.bodyJson, { maxChars: 4_000 });

      if (sanitized.plainText.trim().length === 0) {
        throw new ORPCError('BAD_REQUEST', { message: 'Comment body cannot be empty.' });
      }

      const nowMs = Date.now();

      const insertedRows = await context.db
        .insert(comments)
        .values({
          id: `cmt_${crypto.randomUUID()}`,
          caseId: input.caseId,
          parentId: input.parentId ?? null,
          authorId: context.actor.user.id,
          bodyJson: JSON.stringify(sanitized.json),
          bodyText: sanitized.plainText,
          createdAt: nowMs,
          updatedAt: nowMs,
        })
        .returning();

      const inserted = requireFirstRow(insertedRows, 'comment');

      await recomputeCaseAggregates(context.db, input.caseId, nowMs);

      return inserted;
    }),

  hide: mutationProcedure
    .input(z.object({ commentId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(comments)
        .set({ hiddenAt: nowMs, updatedAt: nowMs })
        .where(eq(comments.id, input.commentId))
        .returning();

      if (!updated) {
        throw new ORPCError('NOT_FOUND', { message: 'Comment not found.' });
      }

      await recomputeCaseAggregates(context.db, updated.caseId, nowMs);

      return updated;
    }),
};
