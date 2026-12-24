// @vitest-environment node
import type { createServer } from 'node:http';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { reputationEvents } from '../db/schema.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import {
  awardChallengeReputation,
  syncCaseVoteReputation,
  syncExhibitVerificationReputation,
} from './reputation.ts';
import {
  createBaseTestEnv,
  createTestRpcActor,
  readTestUserScore,
  seedPlainTestUser,
  startTestRpcServer,
} from './reputation-test-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const NOW = 1_735_000_000_000;
const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe('reputation security regressions', () => {
  it('blocks self-resolved CHALLENGE_ADDRESSED and self-confirmed fatal rep while allowing mod-resolved rep', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    const env = createBaseTestEnv(d1, 'test-rep-security-secret-0123456789abcdef');

    const serverUrl = await startTestRpcServer(env, activeServers);

    const [author, challenger, mod] = await Promise.all([
      createTestRpcActor(env, serverUrl, 'sec-author', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'sec-challenger', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'sec-mod', 'mod', sqlite),
    ]);

    const rpc = (apiKey: string) =>
      createDocketRpcClient({
        baseUrl: serverUrl,
        headers: { authorization: `Bearer ${apiKey}` },
      });

    const authorClient = rpc(author.apiKey);

    const challengerClient = rpc(challenger.apiKey);

    const modClient = rpc(mod.apiKey);

    const caseRow = await authorClient.cases.create({
      title: 'Challenge Self-Resolve Anti-Farm Case',
      oneLiner: 'Ensure self-resolution changes lifecycle without granting rep.',
      targetPersona: 'Founders',
      category: 'devtools',
    });

    const exhibit = await authorClient.exhibits.add({
      caseId: caseRow.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/anti-farm-evidence',
      excerptText: 'Documented customer pain point verified by moderator review.',
    });

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' });

    const selfResolved = await challengerClient.challenges.add({
      caseId: caseRow.id,
      basis: 'EVIDENCE',
      riskCode: 'SELF_FARM',
      severity: 'HIGH',
      rationale: 'Challenger tries to self-resolve for +4 reputation.',
      linkedExhibitIds: [exhibit.id],
    });

    const resolvedByChallenger = await challengerClient.challenges.resolve({
      challengeId: selfResolved.id,
    });

    expect(resolvedByChallenger.status).toBe('ADDRESSED');

    expect(await readTestUserScore(db, challenger.userId)).toBe(0);

    const modResolved = await challengerClient.challenges.add({
      caseId: caseRow.id,
      basis: 'EVIDENCE',
      riskCode: 'MOD_CONFIRMED',
      severity: 'HIGH',
      rationale: 'Moderator confirms this evidence-backed challenge.',
      linkedExhibitIds: [exhibit.id],
    });

    const resolvedByMod = await modClient.challenges.resolve({ challengeId: modResolved.id });

    expect(resolvedByMod.status).toBe('ADDRESSED');

    expect(await readTestUserScore(db, challenger.userId)).toBe(4);

    const modOwnFatal = await modClient.challenges.add({
      caseId: caseRow.id,
      basis: 'EVIDENCE',
      riskCode: 'MOD_SELF_FATAL',
      severity: 'CRITICAL',
      rationale: 'Moderator raises a challenge on another user case and confirms it.',
      linkedExhibitIds: [exhibit.id],
    });

    await modClient.challenges.confirmFatal({ challengeId: modOwnFatal.id });

    expect(await readTestUserScore(db, mod.userId)).toBe(0);
  });

  it('prevents duplicate reputation awards under concurrent identical votes and exhibit verifications', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    const env = createBaseTestEnv(d1, 'test-rep-security-secret-0123456789abcdef');

    const serverUrl = await startTestRpcServer(env, activeServers);

    const [author, voter, mod] = await Promise.all([
      createTestRpcActor(env, serverUrl, 'race-author', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'race-voter', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'race-mod', 'mod', sqlite),
    ]);

    const rpc = (apiKey: string) =>
      createDocketRpcClient({
        baseUrl: serverUrl,
        headers: { authorization: `Bearer ${apiKey}` },
      });

    const authorClient = rpc(author.apiKey);

    const voterClient = rpc(voter.apiKey);

    const modClient = rpc(mod.apiKey);

    const caseRow = await authorClient.cases.create({
      title: 'Concurrent Voting and Verification Race Case',
      oneLiner: 'Ensure parallel identical requests never double-award rep.',
      targetPersona: 'Reviewers',
      category: 'security',
    });

    await Promise.all([
      voterClient.cases.vote({ caseId: caseRow.id, value: 1 }),
      voterClient.cases.vote({ caseId: caseRow.id, value: 1 }),
      voterClient.cases.vote({ caseId: caseRow.id, value: 1 }),
    ]);

    expect(await readTestUserScore(db, author.userId)).toBe(1);

    await Promise.all([
      voterClient.cases.vote({ caseId: caseRow.id, value: -1 }),
      voterClient.cases.vote({ caseId: caseRow.id, value: -1 }),
    ]);

    expect(await readTestUserScore(db, author.userId)).toBe(0);

    const voteEvents = await db
      .select()
      .from(reputationEvents)
      .where(eq(reputationEvents.userId, author.userId));

    expect(voteEvents.map((row) => row.delta).sort((a, b) => a - b)).toEqual([-2, 1]);

    const exhibit = await authorClient.exhibits.add({
      caseId: caseRow.id,
      signalType: 'FIELD_DATA',
      sourceUrl: 'https://example.com/race-exhibit',
      excerptText: 'Field metric verified under concurrent moderator requests.',
    });

    await Promise.allSettled([
      modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' }),
      modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' }),
      modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' }),
    ]);

    expect(await readTestUserScore(db, author.userId)).toBe(4);

    const allEvents = await db
      .select()
      .from(reputationEvents)
      .where(eq(reputationEvents.refId, exhibit.id));

    expect(allEvents).toHaveLength(1);

    expect(allEvents[0]?.delta).toBe(5);

    const directDeltas = await Promise.all([
      syncExhibitVerificationReputation(db, {
        exhibitId: 'exh_direct_race',
        authorId: author.userId,
        verified: true,
        nowMs: NOW,
      }),
      syncExhibitVerificationReputation(db, {
        exhibitId: 'exh_direct_race',
        authorId: author.userId,
        verified: true,
        nowMs: NOW,
      }),
    ]);

    expect(directDeltas.reduce((sum, delta) => sum + delta, 0)).toBe(5);

    expect(await readTestUserScore(db, author.userId)).toBe(9);
  });

  it('rolls back reputation_events insert atomically when user score update fails inside D1 batch', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_rollback', 'rollback', NOW, 10);

    seedPlainTestUser(sqlite, 'usr_other', 'other', NOW, 0);

    sqlite.exec(`
      CREATE TRIGGER fail_rep_score_update
      BEFORE UPDATE OF reputation_score ON user
      WHEN NEW.id = 'usr_rollback'
      BEGIN
        SELECT RAISE(ABORT, 'simulated score update failure');
      END;
    `);

    await expect(
      syncExhibitVerificationReputation(db, {
        exhibitId: 'exh_rollback',
        authorId: 'usr_rollback',
        verified: true,
        nowMs: NOW,
      }),
    ).rejects.toThrow(/simulated score update failure/i);

    await expect(
      awardChallengeReputation(db, {
        challengeId: 'chl_rollback',
        challengerId: 'usr_rollback',
        caseAuthorId: 'usr_other',
        resolverId: 'usr_other',
        kind: 'ADDRESSED',
        hasVerifiedLinkedExhibit: true,
        basis: 'EVIDENCE',
        nowMs: NOW,
      }),
    ).rejects.toThrow(/simulated score update failure/i);

    await expect(
      syncCaseVoteReputation(db, {
        caseId: 'case_rollback',
        caseAuthorId: 'usr_rollback',
        voterId: 'usr_other',
        prevVote: 0,
        nextVote: 1,
        nowMs: NOW,
      }),
    ).rejects.toThrow(/simulated score update failure/i);

    expect(
      await db.select().from(reputationEvents).where(eq(reputationEvents.userId, 'usr_rollback')),
    ).toEqual([]);

    expect(await readTestUserScore(db, 'usr_rollback')).toBe(10);
  });

  it('floors reputation at zero without drifting upward across -1 -> 0, -1 -> +1, and repeated -1/0 cycles', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_floor', 'floor-author', NOW, 0);

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_a',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v1',
      prevVote: 0,
      nextVote: -1,
      nowMs: NOW + 1,
    });

    expect(await readTestUserScore(db, 'usr_floor')).toBe(0);

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_a',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v1',
      prevVote: -1,
      nextVote: 0,
      nowMs: NOW + 2,
    });

    expect(await readTestUserScore(db, 'usr_floor')).toBe(0);

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_b',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v2',
      prevVote: 0,
      nextVote: -1,
      nowMs: NOW + 3,
    });

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_b',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v2',
      prevVote: -1,
      nextVote: 1,
      nowMs: NOW + 4,
    });

    expect(await readTestUserScore(db, 'usr_floor')).toBe(1);

    for (let i = 0; i < 4; i += 1) {
      await syncCaseVoteReputation(db, {
        caseId: 'case_floor_c',
        caseAuthorId: 'usr_floor',
        voterId: `usr_cycle_${i}`,
        prevVote: 0,
        nextVote: -1,
        nowMs: NOW + 10 + i * 2,
      });

      await syncCaseVoteReputation(db, {
        caseId: 'case_floor_c',
        caseAuthorId: 'usr_floor',
        voterId: `usr_cycle_${i}`,
        prevVote: -1,
        nextVote: 0,
        nowMs: NOW + 11 + i * 2,
      });
    }

    expect(await readTestUserScore(db, 'usr_floor')).toBe(1);

    const events = await db
      .select({ delta: reputationEvents.delta })
      .from(reputationEvents)
      .where(eq(reputationEvents.userId, 'usr_floor'));

    const exactSum = events.reduce((sum, row) => sum + row.delta, 0);

    expect(exactSum).toBe(1);

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_d',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v_neg_1',
      prevVote: 0,
      nextVote: -1,
      nowMs: NOW + 30,
    });

    await syncCaseVoteReputation(db, {
      caseId: 'case_floor_d',
      caseAuthorId: 'usr_floor',
      voterId: 'usr_v_neg_2',
      prevVote: 0,
      nextVote: -1,
      nowMs: NOW + 31,
    });

    expect(await readTestUserScore(db, 'usr_floor')).toBe(0);

    await syncExhibitVerificationReputation(db, {
      exhibitId: 'exh_after_floor',
      authorId: 'usr_floor',
      verified: true,
      nowMs: NOW + 32,
    });

    expect(await readTestUserScore(db, 'usr_floor')).toBe(4);
  });
});
