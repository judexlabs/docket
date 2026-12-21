import {
  CaseInputSchema,
  type LifecycleState,
  LifecycleStateSchema,
  canTransitionCase,
  computeHeatScore,
  sanitizeTiptapDoc,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { caseVotes, cases } from '../../db/schema.ts';
import { readCaseTransitionCounts, recomputeCaseAggregates } from '../case-aggregates.ts';
import { casesReadProcedures } from './cases-read.ts';
import { enforceScopeAndRateLimit, mutationProcedure, requireModOrAdmin } from './context.ts';

function slugifyTitle(title: string) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);

  const safeBase = base.length >= 3 ? base : 'case';

  return `${safeBase}-${crypto.randomUUID().slice(0, 8)}`;
}

function resolveCaseActorRole(role: 'user' | 'mod' | 'admin', userId: string, authorId: string) {
  if (role === 'admin' || role === 'mod') {
    return role;
  }

  if (userId === authorId) {
    return 'author' as const;
  }

  return null;
}

export const casesRouter = {
  ...casesReadProcedures,

  create: mutationProcedure.input(CaseInputSchema).handler(async ({ input, context }) => {
    await enforceScopeAndRateLimit(context, {
      scope: 'cases:write',
      action: 'case:create',
      limit: 10,
      windowSeconds: 3600,
    });

    const sanitized = sanitizeTiptapDoc(input.bodyJson);

    const nowMs = Date.now();

    const id = `case_${crypto.randomUUID()}`;

    const slug = slugifyTitle(input.title);

    const heatScore = computeHeatScore({
      weightedPoints: 0,
      hasVerifiedExhibit: false,
      createdAtSec: Math.floor(nowMs / 1000),
    });

    const [inserted] = await context.db
      .insert(cases)
      .values({
        id,
        slug,
        authorId: context.actor.user.id,
        title: input.title.trim(),
        oneLiner: input.oneLiner.trim(),
        targetPersona: input.targetPersona.trim(),
        category: input.category.trim().toLowerCase(),
        bodyJson: JSON.stringify(sanitized.json),
        bodyText: sanitized.plainText,
        lifecycleState: 'FILED',
        qualityTier: 'UNVERIFIED',
        scoreComposite: 0,
        scoreEvidence: 0,
        scoreMarket: 0,
        scoreMoat: 0,
        scoreRisk: 50,
        heatScore,
        createdAt: nowMs,
        updatedAt: nowMs,
      })
      .returning();

    return inserted!;
  }),

  setLifecycleState: mutationProcedure
    .input(
      z.object({
        caseId: z.string().min(1),
        targetState: LifecycleStateSchema,
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'case:transition',
        limit: 30,
        windowSeconds: 3600,
      });

      const [caseRow] = await context.db
        .select()
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const actorRole = resolveCaseActorRole(
        context.actor.user.role,
        context.actor.user.id,
        caseRow.authorId,
      );

      if (!actorRole) {
        throw new ORPCError('FORBIDDEN', {
          message: 'You are not permitted to change this case lifecycle state.',
        });
      }

      const currentState = caseRow.lifecycleState as LifecycleState;

      const counts = await readCaseTransitionCounts(context.db, caseRow.id);

      const transition = canTransitionCase(currentState, input.targetState, {
        actor: actorRole,
        verifiedExhibitCount: counts.verifiedExhibitCount,
        openCriticalEvidenceChallenges: counts.openCriticalEvidenceChallenges,
        openCriticalKillCriteria: counts.openCriticalKillCriteria,
      });

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Lifecycle transition is not permitted.',
        });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(cases)
        .set({ lifecycleState: input.targetState, updatedAt: nowMs })
        .where(and(eq(cases.id, caseRow.id), eq(cases.lifecycleState, currentState)))
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Case lifecycle state changed concurrently.',
        });
      }

      await recomputeCaseAggregates(context.db, caseRow.id, nowMs);

      return updated;
    }),

  dismiss: mutationProcedure
    .input(z.object({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'case:transition',
        limit: 30,
        windowSeconds: 3600,
      });

      const [caseRow] = await context.db
        .select()
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const actorRole = resolveCaseActorRole(
        context.actor.user.role,
        context.actor.user.id,
        caseRow.authorId,
      );

      if (!actorRole) {
        throw new ORPCError('FORBIDDEN', {
          message: 'Only the case author, a moderator, or an admin may dismiss this case.',
        });
      }

      const currentState = caseRow.lifecycleState as LifecycleState;

      const counts = await readCaseTransitionCounts(context.db, caseRow.id);

      const transition = canTransitionCase(currentState, 'DISMISSED', {
        actor: actorRole,
        verifiedExhibitCount: counts.verifiedExhibitCount,
        openCriticalEvidenceChallenges: counts.openCriticalEvidenceChallenges,
        openCriticalKillCriteria: counts.openCriticalKillCriteria,
      });

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Case dismissal is not permitted.',
        });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(cases)
        .set({ lifecycleState: 'DISMISSED', updatedAt: nowMs })
        .where(and(eq(cases.id, caseRow.id), eq(cases.lifecycleState, currentState)))
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Case lifecycle state changed concurrently.',
        });
      }

      await recomputeCaseAggregates(context.db, caseRow.id, nowMs);

      return updated;
    }),

  reopen: mutationProcedure
    .input(z.object({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'case:transition',
        limit: 30,
        windowSeconds: 3600,
      });

      const role = requireModOrAdmin(context.actor);

      const [caseRow] = await context.db
        .select()
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const currentState = caseRow.lifecycleState as LifecycleState;

      const counts = await readCaseTransitionCounts(context.db, caseRow.id);

      const transition = canTransitionCase(currentState, 'EXAMINING', {
        actor: role,
        verifiedExhibitCount: counts.verifiedExhibitCount,
        openCriticalEvidenceChallenges: counts.openCriticalEvidenceChallenges,
        openCriticalKillCriteria: counts.openCriticalKillCriteria,
      });

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Case reopen is not permitted.',
        });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(cases)
        .set({ lifecycleState: 'EXAMINING', updatedAt: nowMs })
        .where(and(eq(cases.id, caseRow.id), eq(cases.lifecycleState, currentState)))
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Case lifecycle state changed concurrently.',
        });
      }

      await recomputeCaseAggregates(context.db, caseRow.id, nowMs);

      return updated;
    }),

  hide: mutationProcedure
    .input(z.object({ caseId: z.string().min(1), reason: z.string().min(1).max(300) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      requireModOrAdmin(context.actor);

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(cases)
        .set({ hiddenAt: nowMs, hiddenReason: input.reason.trim(), updatedAt: nowMs })
        .where(eq(cases.id, input.caseId))
        .returning();

      if (!updated) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      return updated;
    }),

  vote: mutationProcedure
    .input(
      z.object({
        caseId: z.string().min(1),
        value: z.union([z.literal(-1), z.literal(1)]),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'vote',
        limit: 60,
        windowSeconds: 60,
      });

      const [caseRow] = await context.db
        .select({ id: cases.id })
        .from(cases)
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
        .limit(1);

      if (!caseRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
      }

      const nowMs = Date.now();

      await context.db
        .insert(caseVotes)
        .values({
          caseId: input.caseId,
          userId: context.actor.user.id,
          value: input.value,
          createdAt: nowMs,
        })
        .onConflictDoUpdate({
          target: [caseVotes.caseId, caseVotes.userId],
          set: { value: input.value, createdAt: nowMs },
        });

      const aggregates = await recomputeCaseAggregates(context.db, input.caseId, nowMs);

      return {
        caseId: input.caseId,
        value: input.value,
        voteScore: aggregates?.voteScore ?? 0,
        heatScore: aggregates?.heatScore ?? 0,
      };
    }),
};
