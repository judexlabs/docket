import type { ChallengeBasis, PrecedentOutcome } from '@judexlabs/docket-protocol';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { reputationEvents, user } from '../db/schema.ts';

const EXHIBIT_VERIFIED_POINTS = 5;

const CHALLENGE_ADDRESSED_POINTS = 4;

const CHALLENGE_CONFIRMED_FATAL_POINTS = 20;

const HONEST_SELF_DISMISS_POINTS = 10;

const PRECEDENT_VERIFIED_POINTS = 15;

const MIN_DISMISS_REASON_LENGTH = 20;

const CASE_VOTE_REP_MIN = -10;

const CASE_VOTE_REP_MAX = 50;

const TERMINAL_PRECEDENT_OUTCOMES = new Set<PrecedentOutcome>([
  'SHIPPED_ACTIVE',
  'SHIPPED_PIVOTED',
  'SHUTDOWN_CONFIRMED_KILL',
]);

async function sumReputationEvents(
  db: DocketDb,
  userId: string,
  reasons: readonly string[],
  refId: string,
) {
  const [row] = await db
    .select({ total: sql<number>`coalesce(sum(${reputationEvents.delta}), 0)` })
    .from(reputationEvents)
    .where(
      and(
        eq(reputationEvents.userId, userId),
        inArray(reputationEvents.reason, [...reasons]),
        eq(reputationEvents.refId, refId),
      ),
    );

  return Number(row?.total ?? 0);
}

async function hasReputationEvent(db: DocketDb, userId: string, reason: string, refId: string) {
  const existing = await db
    .select({ id: reputationEvents.id })
    .from(reputationEvents)
    .where(
      and(
        eq(reputationEvents.userId, userId),
        eq(reputationEvents.reason, reason),
        eq(reputationEvents.refId, refId),
      ),
    )
    .limit(1);

  return existing.length > 0;
}

async function applyReputationEvent(
  db: DocketDb,
  input: {
    userId: string;
    delta: number;
    reason: string;
    refId: string;
    nowMs: number;
  },
) {
  if (input.delta === 0) {
    return 0;
  }

  await db.insert(reputationEvents).values({
    id: `rep_${crypto.randomUUID()}`,
    userId: input.userId,
    delta: input.delta,
    reason: input.reason,
    refId: input.refId,
    createdAt: input.nowMs,
  });

  await db
    .update(user)
    .set({
      reputationScore: sql`MAX(0, ${user.reputationScore} + ${input.delta})`,
    })
    .where(eq(user.id, input.userId));

  return input.delta;
}

export async function syncExhibitVerificationReputation(
  db: DocketDb,
  input: {
    exhibitId: string;
    authorId: string;
    verified: boolean;
    nowMs?: number;
  },
) {
  const currentNet = await sumReputationEvents(
    db,
    input.authorId,
    ['EXHIBIT_VERIFIED', 'EXHIBIT_UNVERIFIED'],
    input.exhibitId,
  );

  const targetNet = input.verified ? EXHIBIT_VERIFIED_POINTS : 0;

  const delta = targetNet - currentNet;

  if (delta === 0) {
    return 0;
  }

  return applyReputationEvent(db, {
    userId: input.authorId,
    delta,
    reason: delta > 0 ? 'EXHIBIT_VERIFIED' : 'EXHIBIT_UNVERIFIED',
    refId: input.exhibitId,
    nowMs: input.nowMs ?? Date.now(),
  });
}

export async function awardChallengeReputation(
  db: DocketDb,
  input: {
    challengeId: string;
    challengerId: string;
    caseAuthorId: string;
    kind: 'ADDRESSED' | 'CONFIRMED_FATAL';
    hasVerifiedLinkedExhibit: boolean;
    basis: ChallengeBasis;
    nowMs?: number;
  },
) {
  if (input.challengerId === input.caseAuthorId) {
    return 0;
  }

  if (input.kind === 'ADDRESSED') {
    if (input.basis !== 'EVIDENCE' || !input.hasVerifiedLinkedExhibit) {
      return 0;
    }

    if (
      await hasReputationEvent(db, input.challengerId, 'CHALLENGE_ADDRESSED', input.challengeId)
    ) {
      return 0;
    }

    return applyReputationEvent(db, {
      userId: input.challengerId,
      delta: CHALLENGE_ADDRESSED_POINTS,
      reason: 'CHALLENGE_ADDRESSED',
      refId: input.challengeId,
      nowMs: input.nowMs ?? Date.now(),
    });
  }

  if (
    await hasReputationEvent(db, input.challengerId, 'CHALLENGE_CONFIRMED_FATAL', input.challengeId)
  ) {
    return 0;
  }

  return applyReputationEvent(db, {
    userId: input.challengerId,
    delta: CHALLENGE_CONFIRMED_FATAL_POINTS,
    reason: 'CHALLENGE_CONFIRMED_FATAL',
    refId: input.challengeId,
    nowMs: input.nowMs ?? Date.now(),
  });
}

export async function awardHonestSelfDismissReputation(
  db: DocketDb,
  input: {
    caseId: string;
    authorId: string;
    dismissReason: string;
    hasSubstantiveActivity: boolean;
    nowMs?: number;
  },
) {
  if (
    input.dismissReason.trim().length < MIN_DISMISS_REASON_LENGTH ||
    !input.hasSubstantiveActivity
  ) {
    return 0;
  }

  if (await hasReputationEvent(db, input.authorId, 'HONEST_SELF_DISMISS', input.caseId)) {
    return 0;
  }

  return applyReputationEvent(db, {
    userId: input.authorId,
    delta: HONEST_SELF_DISMISS_POINTS,
    reason: 'HONEST_SELF_DISMISS',
    refId: input.caseId,
    nowMs: input.nowMs ?? Date.now(),
  });
}

export async function awardPrecedentVerifiedReputation(
  db: DocketDb,
  input: {
    precedentId: string;
    authorId: string;
    outcome: PrecedentOutcome;
    nowMs?: number;
  },
) {
  if (!TERMINAL_PRECEDENT_OUTCOMES.has(input.outcome)) {
    return 0;
  }

  if (await hasReputationEvent(db, input.authorId, 'PRECEDENT_VERIFIED', input.precedentId)) {
    return 0;
  }

  return applyReputationEvent(db, {
    userId: input.authorId,
    delta: PRECEDENT_VERIFIED_POINTS,
    reason: 'PRECEDENT_VERIFIED',
    refId: input.precedentId,
    nowMs: input.nowMs ?? Date.now(),
  });
}

export async function syncCaseVoteReputation(
  db: DocketDb,
  input: {
    caseId: string;
    caseAuthorId: string;
    voterId: string;
    prevVote: -1 | 0 | 1;
    nextVote: -1 | 0 | 1;
    nowMs?: number;
  },
) {
  if (input.voterId === input.caseAuthorId) {
    return 0;
  }

  const rawDelta = input.nextVote - input.prevVote;

  if (rawDelta === 0) {
    return 0;
  }

  const currentNet = await sumReputationEvents(
    db,
    input.caseAuthorId,
    ['CASE_VOTE_DELTA'],
    input.caseId,
  );

  const clampedNextNet = Math.max(
    CASE_VOTE_REP_MIN,
    Math.min(CASE_VOTE_REP_MAX, currentNet + rawDelta),
  );

  const appliedDelta = clampedNextNet - currentNet;

  if (appliedDelta === 0) {
    return 0;
  }

  return applyReputationEvent(db, {
    userId: input.caseAuthorId,
    delta: appliedDelta,
    reason: 'CASE_VOTE_DELTA',
    refId: input.caseId,
    nowMs: input.nowMs ?? Date.now(),
  });
}
