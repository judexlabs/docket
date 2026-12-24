import { ORPCError } from '@orpc/server';
import { and, asc, desc, eq, getTableColumns, isNotNull, isNull, ne, or } from 'drizzle-orm';
import { z } from 'zod';
import { cases, comments, exhibits, precedents, user } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import {
  enforceScopeAndRateLimit,
  mutationProcedure,
  publicProcedure,
  requireModOrAdmin,
} from './context.ts';

const QueueLimitSchema = z
  .object({
    limit: z.number().int().min(1).max(100).optional(),
  })
  .default({});

const modReadProcedure = publicProcedure.use(async ({ context, next }) => {
  if (context.banned) {
    throw new ORPCError('FORBIDDEN', { message: 'Account is banned.' });
  }

  if (!context.actor) {
    throw new ORPCError('UNAUTHORIZED', {
      message: 'Authentication is required for this action.',
    });
  }

  requireModOrAdmin(context.actor);

  await enforceScopeAndRateLimit({ ...context, actor: context.actor }, { scope: 'cases:read' });

  context.resHeaders?.set('Cache-Control', 'private, no-store');

  return next({ context: { actor: context.actor } });
});

export const moderationRouter = {
  listPendingPrecedents: modReadProcedure
    .input(QueueLimitSchema)
    .handler(async ({ input, context }) => {
      const limit = input.limit ?? 50;

      return context.db
        .select({
          ...getTableColumns(precedents),
          caseSlug: cases.slug,
          caseTitle: cases.title,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(precedents)
        .innerJoin(cases, eq(precedents.caseId, cases.id))
        .innerJoin(user, eq(precedents.authorId, user.id))
        .where(and(eq(precedents.verificationStatus, 'PENDING'), isNull(cases.deletedAt)))
        .orderBy(asc(precedents.createdAt))
        .limit(limit);
    }),

  listUnverifiedExhibits: modReadProcedure
    .input(QueueLimitSchema)
    .handler(async ({ input, context }) => {
      const limit = input.limit ?? 50;

      return context.db
        .select({
          ...getTableColumns(exhibits),
          caseSlug: cases.slug,
          caseTitle: cases.title,
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(exhibits)
        .innerJoin(cases, eq(exhibits.caseId, cases.id))
        .innerJoin(user, eq(exhibits.authorId, user.id))
        .where(
          and(
            ne(exhibits.verificationStatus, 'VERIFIED'),
            or(
              eq(exhibits.verificationStatus, 'UNVERIFIED'),
              eq(exhibits.excerptMatchStatus, 'MISMATCH'),
            ),
            isNull(cases.deletedAt),
          ),
        )
        .orderBy(asc(exhibits.createdAt))
        .limit(limit);
    }),

  listHiddenContent: modReadProcedure
    .input(QueueLimitSchema)
    .handler(async ({ input, context }) => {
      const limit = input.limit ?? 50;

      const [hiddenCases, hiddenComments, rejectedPrecedents] = await Promise.all([
        context.db
          .select({
            id: cases.id,
            slug: cases.slug,
            title: cases.title,
            lifecycleState: cases.lifecycleState,
            hiddenAt: cases.hiddenAt,
            hiddenReason: cases.hiddenReason,
            authorHandle: user.handle,
            authorName: user.name,
          })
          .from(cases)
          .innerJoin(user, eq(cases.authorId, user.id))
          .where(and(isNotNull(cases.hiddenAt), isNull(cases.deletedAt)))
          .orderBy(desc(cases.hiddenAt))
          .limit(limit),
        context.db
          .select({
            id: comments.id,
            caseId: comments.caseId,
            parentId: comments.parentId,
            bodyText: comments.bodyText,
            hiddenAt: comments.hiddenAt,
            createdAt: comments.createdAt,
            caseSlug: cases.slug,
            caseTitle: cases.title,
            authorHandle: user.handle,
            authorName: user.name,
          })
          .from(comments)
          .innerJoin(cases, eq(comments.caseId, cases.id))
          .innerJoin(user, eq(comments.authorId, user.id))
          .where(
            and(isNotNull(comments.hiddenAt), isNull(comments.deletedAt), isNull(cases.deletedAt)),
          )
          .orderBy(desc(comments.hiddenAt))
          .limit(limit),
        context.db
          .select({
            ...getTableColumns(precedents),
            caseSlug: cases.slug,
            caseTitle: cases.title,
            authorHandle: user.handle,
            authorName: user.name,
          })
          .from(precedents)
          .innerJoin(cases, eq(precedents.caseId, cases.id))
          .innerJoin(user, eq(precedents.authorId, user.id))
          .where(and(eq(precedents.verificationStatus, 'REJECTED'), isNull(cases.deletedAt)))
          .orderBy(desc(precedents.verifiedAt), desc(precedents.createdAt))
          .limit(limit),
      ]);

      return {
        cases: hiddenCases,
        comments: hiddenComments,
        rejectedPrecedents,
      };
    }),

  unhideCase: mutationProcedure
    .input(z.object({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(cases)
        .set({ hiddenAt: null, hiddenReason: null, updatedAt: nowMs })
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .returning();

      if (!updated) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      return updated;
    }),

  unhideComment: mutationProcedure
    .input(z.object({ commentId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(comments)
        .set({ hiddenAt: null, updatedAt: nowMs })
        .where(and(eq(comments.id, input.commentId), isNull(comments.deletedAt)))
        .returning();

      if (!updated) {
        throw new ORPCError('NOT_FOUND', { message: 'Comment not found.' });
      }

      await recomputeCaseAggregates(context.db, updated.caseId, nowMs);

      return updated;
    }),
};
