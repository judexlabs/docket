import {
  CaseInputSchema,
  type LifecycleState,
  LifecycleStateSchema,
  canTransitionCase,
  computeHeatScore,
  sanitizeTiptapDoc,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { caseVotes, cases, challenges, evaluations } from '../../db/schema.ts';
import { readCaseTransitionCounts, recomputeCaseAggregates } from '../case-aggregates.ts';
import { awardHonestSelfDismissReputation, syncCaseVoteReputation } from '../reputation.ts';
import { assertCaseReadable } from './case-visibility.ts';
import { casesReadProcedures } from './cases-read.ts';
import { casesUpdateProcedures, resolveCaseActorRole } from './cases-update.ts';
import { enforceScopeAndRateLimit, mutationProcedure, requireModOrAdmin } from './context.ts';
import { requireFirstRow } from './db-helpers.ts';
import { dossierReadProcedures } from './dossier-read.ts';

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

export const casesRouter = {
  ...casesReadProcedures,
  ...dossierReadProcedures,
  ...casesUpdateProcedures,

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

    const insertedRows = await context.db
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

    return requireFirstRow(insertedRows, 'case');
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
        .where(
          and(
            eq(cases.id, caseRow.id),
            eq(cases.lifecycleState, currentState),
            isNull(cases.deletedAt),
          ),
        )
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
    .input(z.object({ caseId: z.string().min(1), reason: z.string().max(500).optional() }))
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

      const cleanReason = input.reason ? stripInvisibleAndComments(input.reason).trim() : '';

      const [updated] = await context.db
        .update(cases)
        .set({
          lifecycleState: 'DISMISSED',
          dismissReason: cleanReason.length > 0 ? cleanReason : null,
          updatedAt: nowMs,
        })
        .where(
          and(
            eq(cases.id, caseRow.id),
            eq(cases.lifecycleState, currentState),
            isNull(cases.deletedAt),
          ),
        )
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Case lifecycle state changed concurrently.',
        });
      }

      await recomputeCaseAggregates(context.db, caseRow.id, nowMs);

      if (context.actor.user.id === caseRow.authorId) {
        const [evalRows, externalChallengeRows] = await Promise.all([
          context.db
            .select({ id: evaluations.id })
            .from(evaluations)
            .where(eq(evaluations.caseId, caseRow.id))
            .limit(1),
          context.db
            .select({ id: challenges.id })
            .from(challenges)
            .where(
              and(eq(challenges.caseId, caseRow.id), ne(challenges.authorId, caseRow.authorId)),
            )
            .limit(1),
        ]);

        await awardHonestSelfDismissReputation(context.db, {
          caseId: caseRow.id,
          authorId: caseRow.authorId,
          dismissReason: cleanReason,
          hasSubstantiveActivity:
            counts.verifiedExhibitCount >= 1 ||
            evalRows.length >= 1 ||
            externalChallengeRows.length >= 1,
          nowMs,
        });
      }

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
        .where(
          and(
            eq(cases.id, caseRow.id),
            eq(cases.lifecycleState, currentState),
            isNull(cases.deletedAt),
          ),
        )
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
        .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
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
        value: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
      }),
    )
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'vote',
        limit: 60,
        windowSeconds: 60,
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      const nowMs = Date.now();

      let prevVote: -1 | 0 | 1 | null = null;

      if (input.value === 0) {
        const [deletedVote] = await context.db
          .delete(caseVotes)
          .where(
            and(eq(caseVotes.caseId, input.caseId), eq(caseVotes.userId, context.actor.user.id)),
          )
          .returning({ value: caseVotes.value });

        if (deletedVote) {
          prevVote = deletedVote.value === 1 ? 1 : -1;
        }
      } else {
        const [insertedVote] = await context.db
          .insert(caseVotes)
          .values({
            caseId: input.caseId,
            userId: context.actor.user.id,
            value: input.value,
            createdAt: nowMs,
          })
          .onConflictDoNothing({ target: [caseVotes.caseId, caseVotes.userId] })
          .returning({ value: caseVotes.value });

        if (insertedVote) {
          prevVote = 0;
        } else {
          const oppositeVote = input.value === 1 ? -1 : 1;

          const [flippedVote] = await context.db
            .update(caseVotes)
            .set({ value: input.value, createdAt: nowMs })
            .where(
              and(
                eq(caseVotes.caseId, input.caseId),
                eq(caseVotes.userId, context.actor.user.id),
                eq(caseVotes.value, oppositeVote),
              ),
            )
            .returning({ value: caseVotes.value });

          if (flippedVote) {
            prevVote = oppositeVote;
          }
        }
      }

      if (prevVote === null) {
        const [existingCase] = await context.db
          .select({ voteScore: cases.voteScore, heatScore: cases.heatScore })
          .from(cases)
          .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
          .limit(1);

        return {
          caseId: input.caseId,
          value: input.value,
          voteScore: existingCase?.voteScore ?? 0,
          heatScore: existingCase?.heatScore ?? 0,
        };
      }

      const [aggregates, caseRows] = await Promise.all([
        recomputeCaseAggregates(context.db, input.caseId, nowMs),
        context.db
          .select({ authorId: cases.authorId })
          .from(cases)
          .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
          .limit(1),
      ]);

      if (caseRows[0]) {
        await syncCaseVoteReputation(context.db, {
          caseId: input.caseId,
          caseAuthorId: caseRows[0].authorId,
          voterId: context.actor.user.id,
          prevVote,
          nextVote: input.value,
          nowMs,
        });
      }

      return {
        caseId: input.caseId,
        value: input.value,
        voteScore: aggregates?.voteScore ?? 0,
        heatScore: aggregates?.heatScore ?? 0,
      };
    }),
};
