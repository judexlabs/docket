import type { ChallengeBasis, PrecedentOutcome } from '@judexlabs/docket-protocol';
import type { DocketDb } from '../db/index.ts';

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

function buildScoreUpdateStatement(db: DocketDb, userId: string, eventId: string) {
  return db.$client
    .prepare(
      `UPDATE user
       SET reputation_score = MAX(
         0,
         (SELECT COALESCE(SUM(delta), 0) FROM reputation_events WHERE user_id = ?)
       )
       WHERE id = ?
         AND EXISTS (SELECT 1 FROM reputation_events WHERE id = ?)`,
    )
    .bind(userId, userId, eventId);
}

async function applyOnceReputationEvent(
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

  const eventId = `rep_${crypto.randomUUID()}`;

  const insertStmt = db.$client
    .prepare(
      `INSERT INTO reputation_events (id, user_id, delta, reason, ref_id, created_at)
       SELECT ?, ?, ?, ?, ?, ?
       WHERE NOT EXISTS (
         SELECT 1 FROM reputation_events
         WHERE user_id = ? AND reason = ? AND ref_id = ?
       )
       RETURNING delta`,
    )
    .bind(
      eventId,
      input.userId,
      input.delta,
      input.reason,
      input.refId,
      input.nowMs,
      input.userId,
      input.reason,
      input.refId,
    );

  const updateStmt = buildScoreUpdateStatement(db, input.userId, eventId);

  const [insertResult] = await db.$client.batch<{ delta: number }>([insertStmt, updateStmt]);

  return Number(insertResult?.results?.[0]?.delta ?? 0);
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
  const eventId = `rep_${crypto.randomUUID()}`;

  const targetNet = input.verified ? EXHIBIT_VERIFIED_POINTS : 0;

  const nowMs = input.nowMs ?? Date.now();

  const insertStmt = db.$client
    .prepare(
      `INSERT INTO reputation_events (id, user_id, delta, reason, ref_id, created_at)
       SELECT
         ?,
         ?,
         (? - current_net),
         CASE WHEN (? - current_net) > 0 THEN 'EXHIBIT_VERIFIED' ELSE 'EXHIBIT_UNVERIFIED' END,
         ?,
         ?
       FROM (
         SELECT COALESCE(SUM(delta), 0) AS current_net
         FROM reputation_events
         WHERE user_id = ?
           AND reason IN ('EXHIBIT_VERIFIED', 'EXHIBIT_UNVERIFIED')
           AND ref_id = ?
       )
       WHERE (? - current_net) != 0
       RETURNING delta`,
    )
    .bind(
      eventId,
      input.authorId,
      targetNet,
      targetNet,
      input.exhibitId,
      nowMs,
      input.authorId,
      input.exhibitId,
      targetNet,
    );

  const updateStmt = buildScoreUpdateStatement(db, input.authorId, eventId);

  const [insertResult] = await db.$client.batch<{ delta: number }>([insertStmt, updateStmt]);

  return Number(insertResult?.results?.[0]?.delta ?? 0);
}

export async function awardChallengeReputation(
  db: DocketDb,
  input: {
    challengeId: string;
    challengerId: string;
    caseAuthorId: string;
    resolverId?: string;
    kind: 'ADDRESSED' | 'CONFIRMED_FATAL';
    hasVerifiedLinkedExhibit: boolean;
    basis: ChallengeBasis;
    nowMs?: number;
  },
) {
  if (input.challengerId === input.caseAuthorId) {
    return 0;
  }

  if (input.resolverId !== undefined && input.resolverId === input.challengerId) {
    return 0;
  }

  if (input.kind === 'ADDRESSED') {
    if (!input.resolverId || input.basis !== 'EVIDENCE' || !input.hasVerifiedLinkedExhibit) {
      return 0;
    }

    return applyOnceReputationEvent(db, {
      userId: input.challengerId,
      delta: CHALLENGE_ADDRESSED_POINTS,
      reason: 'CHALLENGE_ADDRESSED',
      refId: input.challengeId,
      nowMs: input.nowMs ?? Date.now(),
    });
  }

  return applyOnceReputationEvent(db, {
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

  return applyOnceReputationEvent(db, {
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

  return applyOnceReputationEvent(db, {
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

  const eventId = `rep_${crypto.randomUUID()}`;

  const nowMs = input.nowMs ?? Date.now();

  const insertStmt = db.$client
    .prepare(
      `INSERT INTO reputation_events (id, user_id, delta, reason, ref_id, created_at)
       SELECT ?, ?, (clamped_net - current_net), 'CASE_VOTE_DELTA', ?, ?
       FROM (
         SELECT current_net, MIN(?, MAX(?, current_net + ?)) AS clamped_net
         FROM (
           SELECT COALESCE(SUM(delta), 0) AS current_net
           FROM reputation_events
           WHERE user_id = ? AND reason = 'CASE_VOTE_DELTA' AND ref_id = ?
         )
       )
       WHERE (clamped_net - current_net) != 0
       RETURNING delta`,
    )
    .bind(
      eventId,
      input.caseAuthorId,
      input.caseId,
      nowMs,
      CASE_VOTE_REP_MAX,
      CASE_VOTE_REP_MIN,
      rawDelta,
      input.caseAuthorId,
      input.caseId,
    );

  const updateStmt = buildScoreUpdateStatement(db, input.caseAuthorId, eventId);

  const [insertResult] = await db.$client.batch<{ delta: number }>([insertStmt, updateStmt]);

  return Number(insertResult?.results?.[0]?.delta ?? 0);
}
