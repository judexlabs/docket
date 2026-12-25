import {
  ExhibitInputSchema,
  sha256Hex,
  stripInvisibleAndComments,
  validateExhibitUrl,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, getTableColumns } from 'drizzle-orm';
import { z } from 'zod';
import { exhibits, user } from '../../db/schema.ts';
import { tryConsumeDailyBudget } from '../budgets.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { parsePositiveInt } from '../env.ts';
import { syncExhibitVerificationReputation } from '../reputation.ts';
import { assertCaseReadable } from './case-visibility.ts';
import {
  enforceScopeAndRateLimit,
  mutationProcedure,
  publicProcedure,
  requireModOrAdmin,
} from './context.ts';
import { requireFirstRow } from './db-helpers.ts';

interface WorkflowBinding {
  create(options: { params: Record<string, string> }): Promise<unknown>;
}

function getWorkflowBinding(candidate: unknown) {
  if (!candidate || typeof candidate !== 'object') {
    return null;
  }

  const createFn = (candidate as { create?: unknown }).create;

  return typeof createFn === 'function' ? (candidate as WorkflowBinding) : null;
}

export const exhibitsRouter = {
  listByCase: publicProcedure
    .input(z.object({ caseId: z.string().min(1), limit: z.number().int().min(1).optional() }))
    .handler(async ({ input, context }) => {
      await assertCaseReadable(context.db, input.caseId, context.actor);

      const limit = Math.min(50, Math.max(1, input.limit ?? 50));

      return context.db
        .select({
          ...getTableColumns(exhibits),
          authorHandle: user.handle,
          authorName: user.name,
        })
        .from(exhibits)
        .innerJoin(user, eq(exhibits.authorId, user.id))
        .where(eq(exhibits.caseId, input.caseId))
        .orderBy(asc(exhibits.createdAt))
        .limit(limit);
    }),

  add: mutationProcedure
    .input(ExhibitInputSchema.extend({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'exhibit:add',
        limit: 20,
        windowSeconds: 3600,
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      const checkedUrl = validateExhibitUrl(input.sourceUrl);

      if (!checkedUrl.ok) {
        throw new ORPCError('BAD_REQUEST', { message: checkedUrl.reason });
      }

      const cleanExcerpt = stripInvisibleAndComments(input.excerptText).trim();

      if (cleanExcerpt.length === 0) {
        throw new ORPCError('BAD_REQUEST', { message: 'Excerpt text cannot be empty.' });
      }

      const nowMs = Date.now();

      const id = `exh_${crypto.randomUUID()}`;

      const snapshotSha256 = await sha256Hex(cleanExcerpt);

      const insertedRows = await context.db
        .insert(exhibits)
        .values({
          id,
          caseId: input.caseId,
          authorId: context.actor.user.id,
          signalType: input.signalType,
          sourceUrl: checkedUrl.normalizedUrl,
          excerptText: cleanExcerpt,
          snapshotSha256,
          verificationStatus: 'PENDING',
          capturedAt: nowMs,
          createdAt: nowMs,
        })
        .returning();

      const inserted = requireFirstRow(insertedRows, 'exhibit');

      await recomputeCaseAggregates(context.db, input.caseId, nowMs);

      const workflow = getWorkflowBinding(context.env.EXHIBIT_WORKFLOW);

      if (workflow) {
        const maxWorkflowRuns = parsePositiveInt(context.env.MAX_DAILY_WORKFLOW_RUNS, 200);

        const budget = await tryConsumeDailyBudget(context.db, 'workflow_run', maxWorkflowRuns);

        if (budget.allowed) {
          try {
            await workflow.create({
              params: {
                exhibitId: id,
                caseId: input.caseId,
                url: checkedUrl.normalizedUrl,
                userId: context.actor.user.id,
              },
            });
          } catch {
            return inserted;
          }
        }
      }

      return inserted;
    }),

  verify: mutationProcedure
    .input(
      z.object({
        exhibitId: z.string().min(1),
        verificationStatus: z.enum(['VERIFIED', 'UNVERIFIED']),
        httpStatus: z.number().int().min(100).max(599).nullable().optional(),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const [existing] = await context.db
        .select()
        .from(exhibits)
        .where(eq(exhibits.id, input.exhibitId))
        .limit(1);

      if (!existing) {
        throw new ORPCError('NOT_FOUND', { message: 'Exhibit not found.' });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(exhibits)
        .set({
          verificationStatus: input.verificationStatus,
          httpStatus: input.httpStatus ?? existing.httpStatus,
          verificationNote: 'MOD_OVERRIDE',
          verifiedAt: input.verificationStatus === 'VERIFIED' ? nowMs : null,
        })
        .where(
          and(
            eq(exhibits.id, existing.id),
            eq(exhibits.verificationStatus, existing.verificationStatus),
          ),
        )
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Exhibit verification status changed concurrently.',
        });
      }

      await recomputeCaseAggregates(context.db, existing.caseId, nowMs);

      await syncExhibitVerificationReputation(context.db, {
        exhibitId: existing.id,
        authorId: existing.authorId,
        verified: input.verificationStatus === 'VERIFIED',
        nowMs,
      });

      return updated;
    }),
};
