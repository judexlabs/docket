import {
  type ChallengeBasis,
  ChallengeInputSchema,
  type ChallengeSeverity,
  type ChallengeStatus,
  type LifecycleState,
  canTransitionCase,
  canTransitionChallengeStatus,
  resolveNextStateAfterChallenge,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { cases, challenges, exhibits } from '../../db/schema.ts';
import { recomputeCaseAggregates } from '../case-aggregates.ts';
import { awardChallengeReputation } from '../reputation.ts';
import { assertCaseReadable } from './case-visibility.ts';
import { enforceScopeAndRateLimit, mutationProcedure } from './context.ts';
import { requireFirstRow } from './db-helpers.ts';

function parseLinkedExhibitIds(raw: string) {
  try {
    const parsed: unknown = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      return [] as string[];
    }

    return parsed.filter((item): item is string => typeof item === 'string' && item.length > 0);
  } catch {
    return [] as string[];
  }
}

async function syncCaseStateAfterChallenge(
  db: Parameters<typeof recomputeCaseAggregates>[0],
  caseId: string,
  nowMs: number,
) {
  const [caseRow] = await db
    .select({ id: cases.id, lifecycleState: cases.lifecycleState })
    .from(cases)
    .where(eq(cases.id, caseId))
    .limit(1);

  const aggregates = await recomputeCaseAggregates(db, caseId, nowMs);

  if (!caseRow || !aggregates) {
    return;
  }

  const allChallenges = await db
    .select({
      basis: challenges.basis,
      severity: challenges.severity,
      status: challenges.status,
    })
    .from(challenges)
    .where(eq(challenges.caseId, caseId));

  const currentState = caseRow.lifecycleState as LifecycleState;

  const nextState = resolveNextStateAfterChallenge(
    currentState,
    allChallenges.map((row) => ({
      basis: row.basis as ChallengeBasis,
      severity: row.severity as ChallengeSeverity,
      status: row.status as ChallengeStatus,
    })),
    aggregates.verifiedExhibitCount,
  );

  if (nextState === currentState) {
    return;
  }

  const transition = canTransitionCase(currentState, nextState, {
    actor: 'system',
    verifiedExhibitCount: aggregates.verifiedExhibitCount,
    openCriticalEvidenceChallenges: aggregates.openCriticalEvidenceChallenges,
    openCriticalKillCriteria: aggregates.openCriticalKillCriteria,
    hasFatalKillVerdict: allChallenges.some(
      (row) =>
        row.basis === 'EVIDENCE' && row.severity === 'CRITICAL' && row.status === 'CONFIRMED_FATAL',
    ),
  });

  if (transition.allowed) {
    await db
      .update(cases)
      .set({ lifecycleState: nextState, updatedAt: nowMs })
      .where(and(eq(cases.id, caseId), eq(cases.lifecycleState, currentState)));
  }
}

export const challengesRouter = {
  add: mutationProcedure
    .input(ChallengeInputSchema.extend({ caseId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, {
        scope: 'cases:write',
        action: 'challenge:add',
        limit: 20,
        windowSeconds: 3600,
      });

      await assertCaseReadable(context.db, input.caseId, context.actor);

      const uniqueExhibitIds = [...new Set(input.linkedExhibitIds)];

      if (uniqueExhibitIds.length > 0) {
        const linked = await context.db
          .select({ id: exhibits.id })
          .from(exhibits)
          .where(and(eq(exhibits.caseId, input.caseId), inArray(exhibits.id, uniqueExhibitIds)));

        if (linked.length !== uniqueExhibitIds.length) {
          throw new ORPCError('BAD_REQUEST', {
            message: 'All linkedExhibitIds must belong to the target case.',
          });
        }
      }

      const nowMs = Date.now();

      const insertedRows = await context.db
        .insert(challenges)
        .values({
          id: `chl_${crypto.randomUUID()}`,
          caseId: input.caseId,
          authorId: context.actor.user.id,
          basis: input.basis,
          riskCode: stripInvisibleAndComments(input.riskCode).trim(),
          severity: input.severity,
          rationale: stripInvisibleAndComments(input.rationale).trim(),
          linkedExhibitIdsJson: JSON.stringify(uniqueExhibitIds),
          status: 'OPEN',
          createdAt: nowMs,
        })
        .returning();

      const inserted = requireFirstRow(insertedRows, 'challenge');

      await syncCaseStateAfterChallenge(context.db, input.caseId, nowMs);

      return inserted;
    }),

  resolve: mutationProcedure
    .input(z.object({ challengeId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      const [challengeRow] = await context.db
        .select()
        .from(challenges)
        .where(eq(challenges.id, input.challengeId))
        .limit(1);

      if (!challengeRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Challenge not found.' });
      }

      const challengeActor =
        context.actor.user.role === 'admin'
          ? 'admin'
          : context.actor.user.role === 'mod'
            ? 'mod'
            : challengeRow.authorId === context.actor.user.id
              ? 'challenger'
              : 'author';

      if (challengeActor === 'author') {
        throw new ORPCError('FORBIDDEN', {
          message: 'Only the challenger, a moderator, or an admin may mark a challenge ADDRESSED.',
        });
      }

      if (challengeRow.status !== 'OPEN') {
        throw new ORPCError('CONFLICT', {
          message: `Challenge is already ${challengeRow.status}.`,
        });
      }

      const transition = canTransitionChallengeStatus(
        challengeRow.status as ChallengeStatus,
        'ADDRESSED',
        { actor: challengeActor },
      );

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Not permitted to resolve this challenge.',
        });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(challenges)
        .set({ status: 'ADDRESSED' })
        .where(and(eq(challenges.id, challengeRow.id), eq(challenges.status, 'OPEN')))
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Challenge status changed concurrently.',
        });
      }

      await syncCaseStateAfterChallenge(context.db, challengeRow.caseId, nowMs);

      const [caseRow] = await context.db
        .select({ authorId: cases.authorId })
        .from(cases)
        .where(eq(cases.id, challengeRow.caseId))
        .limit(1);

      if (caseRow) {
        let hasVerifiedLinkedExhibit = false;

        if (challengeRow.basis === 'EVIDENCE') {
          const linkedIds = parseLinkedExhibitIds(challengeRow.linkedExhibitIdsJson);

          if (linkedIds.length > 0) {
            const verifiedRows = await context.db
              .select({ id: exhibits.id })
              .from(exhibits)
              .where(
                and(
                  eq(exhibits.caseId, challengeRow.caseId),
                  inArray(exhibits.id, linkedIds),
                  eq(exhibits.verificationStatus, 'VERIFIED'),
                ),
              )
              .limit(1);

            hasVerifiedLinkedExhibit = verifiedRows.length > 0;
          }
        }

        await awardChallengeReputation(context.db, {
          challengeId: challengeRow.id,
          challengerId: challengeRow.authorId,
          caseAuthorId: caseRow.authorId,
          resolverId: context.actor.user.id,
          kind: 'ADDRESSED',
          hasVerifiedLinkedExhibit,
          basis: challengeRow.basis as ChallengeBasis,
          nowMs,
        });
      }

      return updated;
    }),

  confirmFatal: mutationProcedure
    .input(z.object({ challengeId: z.string().min(1) }))
    .handler(async ({ input, context }) => {
      await enforceScopeAndRateLimit(context, { scope: 'cases:write' });

      const [challengeRow] = await context.db
        .select()
        .from(challenges)
        .where(eq(challenges.id, input.challengeId))
        .limit(1);

      if (!challengeRow) {
        throw new ORPCError('NOT_FOUND', { message: 'Challenge not found.' });
      }

      const challengeActor =
        context.actor.user.role === 'admin'
          ? 'admin'
          : context.actor.user.role === 'mod'
            ? 'mod'
            : 'author';

      if (challengeActor === 'author') {
        throw new ORPCError('FORBIDDEN', {
          message:
            'Only moderators, admins, or the evaluation system may confirm a fatal challenge.',
        });
      }

      if (challengeRow.status !== 'OPEN') {
        throw new ORPCError('CONFLICT', {
          message: `Challenge is already ${challengeRow.status}.`,
        });
      }

      const transition = canTransitionChallengeStatus(
        challengeRow.status as ChallengeStatus,
        'CONFIRMED_FATAL',
        { actor: challengeActor },
      );

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Not permitted to confirm a fatal challenge.',
        });
      }

      const nowMs = Date.now();

      const [updated] = await context.db
        .update(challenges)
        .set({ status: 'CONFIRMED_FATAL' })
        .where(and(eq(challenges.id, challengeRow.id), eq(challenges.status, 'OPEN')))
        .returning();

      if (!updated) {
        throw new ORPCError('CONFLICT', {
          message: 'Challenge status changed concurrently.',
        });
      }

      await syncCaseStateAfterChallenge(context.db, challengeRow.caseId, nowMs);

      const [caseRow] = await context.db
        .select({ authorId: cases.authorId })
        .from(cases)
        .where(eq(cases.id, challengeRow.caseId))
        .limit(1);

      if (caseRow) {
        await awardChallengeReputation(context.db, {
          challengeId: challengeRow.id,
          challengerId: challengeRow.authorId,
          caseAuthorId: caseRow.authorId,
          resolverId: context.actor.user.id,
          kind: 'CONFIRMED_FATAL',
          hasVerifiedLinkedExhibit: false,
          basis: challengeRow.basis as ChallengeBasis,
          nowMs,
        });
      }

      return updated;
    }),
};
