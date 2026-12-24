// @vitest-environment node
import type { createServer } from 'node:http';
import type { ChallengeBasis, PrecedentOutcome } from '@judexlabs/docket-protocol';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { reputationEvents } from '../db/schema.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import type { ExhibitVerificationResult } from './exhibit-fetcher.ts';
import { persistExhibitVerificationResult } from './persist-exhibit.ts';
import {
  awardChallengeReputation,
  awardHonestSelfDismissReputation,
  awardPrecedentVerifiedReputation,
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

describe('reputation engine unit rules and anti-farming guards', () => {
  it('applies idempotent exhibit verification deltas across VERIFIED and UNVERIFIED flips', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_exh', 'exh-author', NOW);

    for (const [index, [verified, expected]] of (
      [
        [false, 0],
        [true, 5],
        [true, 0],
        [false, -5],
        [false, 0],
        [true, 5],
      ] as const
    ).entries()) {
      expect(
        await syncExhibitVerificationReputation(db, {
          exhibitId: 'exh_1',
          authorId: 'usr_exh',
          verified,
          nowMs: NOW + index,
        }),
      ).toBe(expected);
    }

    expect(await readTestUserScore(db, 'usr_exh')).toBe(5);

    const events = await db
      .select()
      .from(reputationEvents)
      .where(eq(reputationEvents.userId, 'usr_exh'))
      .orderBy(asc(reputationEvents.createdAt));

    expect(events.map((row) => [row.reason, row.delta])).toEqual([
      ['EXHIBIT_VERIFIED', 5],
      ['EXHIBIT_UNVERIFIED', -5],
      ['EXHIBIT_VERIFIED', 5],
    ]);
  });

  it('guards CHALLENGE_ADDRESSED and CHALLENGE_CONFIRMED_FATAL against self-farming and weak evidence', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_author', 'case-author', NOW);

    seedPlainTestUser(sqlite, 'usr_challenger', 'challenger', NOW);

    for (const [
      challengeId,
      challengerId,
      resolverId,
      kind,
      hasVerifiedLinkedExhibit,
      basis,
      expected,
    ] of [
      ['chl_self', 'usr_author', 'usr_mod', 'ADDRESSED', true, 'EVIDENCE', 0],
      ['chl_self_r', 'usr_challenger', 'usr_challenger', 'ADDRESSED', true, 'EVIDENCE', 0],
      ['chl_hyp', 'usr_challenger', 'usr_mod', 'ADDRESSED', true, 'HYPOTHESIS', 0],
      ['chl_unv', 'usr_challenger', 'usr_mod', 'ADDRESSED', false, 'EVIDENCE', 0],
      ['chl_ok', 'usr_challenger', 'usr_mod', 'ADDRESSED', true, 'EVIDENCE', 4],
      ['chl_ok', 'usr_challenger', 'usr_mod', 'ADDRESSED', true, 'EVIDENCE', 0],
      ['chl_f_self', 'usr_author', 'usr_mod', 'CONFIRMED_FATAL', false, 'EVIDENCE', 0],
      ['chl_f_self_r', 'usr_challenger', 'usr_challenger', 'CONFIRMED_FATAL', false, 'EVIDENCE', 0],
      ['chl_f_ok', 'usr_challenger', 'usr_mod', 'CONFIRMED_FATAL', false, 'EVIDENCE', 20],
      ['chl_f_ok', 'usr_challenger', 'usr_mod', 'CONFIRMED_FATAL', false, 'EVIDENCE', 0],
    ] as Array<
      [string, string, string, 'ADDRESSED' | 'CONFIRMED_FATAL', boolean, ChallengeBasis, number]
    >) {
      expect(
        await awardChallengeReputation(db, {
          challengeId,
          challengerId,
          caseAuthorId: 'usr_author',
          resolverId,
          kind,
          hasVerifiedLinkedExhibit,
          basis,
          nowMs: NOW,
        }),
      ).toBe(expected);
    }

    expect(await readTestUserScore(db, 'usr_author')).toBe(0);

    expect(await readTestUserScore(db, 'usr_challenger')).toBe(24);
  });

  it('requires reason >= 20 chars and activity for HONEST_SELF_DISMISS and terminal outcome for PRECEDENT_VERIFIED', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_builder', 'builder', NOW);

    const reason = 'Verified churn exceeds acquisition cost across pilot cohort.';

    for (const [caseId, dismissReason, hasSubstantiveActivity, expected] of [
      ['case_empty', reason, false, 0],
      ['case_short', '   too short   ', true, 0],
      ['case_honest', reason, true, 10],
      ['case_honest', reason, true, 0],
    ] as const) {
      expect(
        await awardHonestSelfDismissReputation(db, {
          caseId,
          authorId: 'usr_builder',
          dismissReason,
          hasSubstantiveActivity,
          nowMs: NOW,
        }),
      ).toBe(expected);
    }

    for (const [precedentId, outcome, expected] of [
      ['prc_wip', 'IN_PROGRESS', 0],
      ['prc_shipped', 'SHIPPED_ACTIVE', 15],
      ['prc_shipped', 'SHIPPED_ACTIVE', 0],
      ['prc_pivoted', 'SHIPPED_PIVOTED', 15],
      ['prc_killed', 'SHUTDOWN_CONFIRMED_KILL', 15],
    ] as Array<[string, PrecedentOutcome, number]>) {
      expect(
        await awardPrecedentVerifiedReputation(db, {
          precedentId,
          authorId: 'usr_builder',
          outcome,
          nowMs: NOW,
        }),
      ).toBe(expected);
    }

    expect(await readTestUserScore(db, 'usr_builder')).toBe(55);
  });

  it('tracks vote deltas, ignores self-votes, clamps net per-case vote rep to [-10, +50], and floors score at 0', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedPlainTestUser(sqlite, 'usr_owner', 'owner', NOW);

    for (const [voterId, prevVote, nextVote, expected] of [
      ['usr_owner', 0, 1, 0],
      ['usr_voter_1', 0, 1, 1],
      ['usr_voter_1', 1, 0, -1],
      ['usr_voter_1', 0, 1, 1],
      ['usr_voter_1', 1, -1, -2],
    ] as Array<[string, -1 | 0 | 1, -1 | 0 | 1, number]>) {
      expect(
        await syncCaseVoteReputation(db, {
          caseId: 'case_flip',
          caseAuthorId: 'usr_owner',
          voterId,
          prevVote,
          nextVote,
          nowMs: NOW,
        }),
      ).toBe(expected);
    }

    expect(await readTestUserScore(db, 'usr_owner')).toBe(0);

    const sumVotes = async (caseId: string, count: number, nextVote: -1 | 1) => {
      let total = 0;

      for (let i = 1; i <= count; i += 1) {
        total += await syncCaseVoteReputation(db, {
          caseId,
          caseAuthorId: 'usr_owner',
          voterId: `usr_${caseId}_${i}`,
          prevVote: 0,
          nextVote,
          nowMs: NOW + i,
        });
      }

      return total;
    };

    expect(await sumVotes('case_up_cap', 55, 1)).toBe(50);

    expect(await sumVotes('case_down_cap', 15, -1)).toBe(-10);
  });
});

describe('reputation hooks and users.getByHandle profile API', () => {
  it('wires hooks across persist-exhibit, exhibits.verify, challenges, cases.vote and exposes public profile without email', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    const env = createBaseTestEnv(d1, 'test-reputation-secret-0123456789abcdef012345');

    const serverUrl = await startTestRpcServer(env, activeServers);

    const [author, challenger, mod] = await Promise.all([
      createTestRpcActor(env, serverUrl, 'alice-dev', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'bob-scout', 'user', sqlite),
      createTestRpcActor(env, serverUrl, 'docket-mod', 'mod', sqlite),
    ]);

    const rpc = (apiKey?: string) =>
      createDocketRpcClient({
        baseUrl: serverUrl,
        ...(apiKey ? { headers: { authorization: `Bearer ${apiKey}` } } : {}),
      });

    const [authorClient, challengerClient, modClient, anonClient] = [
      rpc(author.apiKey),
      rpc(challenger.apiKey),
      rpc(mod.apiKey),
      rpc(),
    ];

    const makeCase = (title: string, category = 'devtools') =>
      authorClient.cases.create({
        title,
        oneLiner: `Validation dossier for ${title.toLowerCase()}.`,
        targetPersona: 'Independent builders',
        category,
      });

    const [caseOne, hiddenCase, dismissedCase] = await Promise.all([
      makeCase('Reputation Integrated Docket Case'),
      makeCase('Hidden Secret Case Draft', 'ops'),
      makeCase('Dismissed Archive Case', 'saas'),
    ]);

    await modClient.cases.hide({ caseId: hiddenCase.id, reason: 'Hidden for test' });

    await authorClient.cases.dismiss({ caseId: dismissedCase.id });

    const exhibit = await authorClient.exhibits.add({
      caseId: caseOne.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/evidence-thread',
      excerptText: 'Teams waste hours manually checking invoice exports every Friday.',
    });

    const verifyResult: ExhibitVerificationResult = {
      normalizedUrl: exhibit.sourceUrl,
      normalizedUrlHash: 'hash123',
      verificationStatus: 'VERIFIED',
      httpStatus: 200,
      snapshotSha256: 'abc123',
      excerptText: exhibit.excerptText,
      r2SnapshotKey: null,
      excerptMatchStatus: 'EXACT',
      excerptMatchScore: 1,
      fetchedPreview: exhibit.excerptText,
      verificationNote: null,
      fetchSource: 'fetch',
      source: 'fetch',
    };

    const persisted = await persistExhibitVerificationResult(db, {
      exhibitId: exhibit.id,
      caseId: caseOne.id,
      result: verifyResult,
    });

    expect(persisted.updated).toBe(true);

    expect(await readTestUserScore(db, author.userId)).toBe(5);

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'UNVERIFIED' });

    expect(await readTestUserScore(db, author.userId)).toBe(0);

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' });

    expect(await readTestUserScore(db, author.userId)).toBe(5);

    await authorClient.cases.vote({ caseId: caseOne.id, value: 1 });

    await challengerClient.cases.vote({ caseId: caseOne.id, value: 1 });

    expect(await readTestUserScore(db, author.userId)).toBe(6);

    await challengerClient.cases.vote({ caseId: caseOne.id, value: -1 });

    expect(await readTestUserScore(db, author.userId)).toBe(4);

    const addChallenge = (
      basis: ChallengeBasis,
      riskCode: string,
      severity: 'MEDIUM' | 'HIGH' | 'CRITICAL',
      linkedExhibitIds: string[],
    ) =>
      challengerClient.challenges.add({
        caseId: caseOne.id,
        basis,
        riskCode,
        severity,
        rationale: `Challenge rationale for ${riskCode} with detailed context.`,
        linkedExhibitIds,
      });

    const addressed = await addChallenge('EVIDENCE', 'DIST_RISK', 'HIGH', [exhibit.id]);

    await modClient.challenges.resolve({ challengeId: addressed.id });

    expect(await readTestUserScore(db, challenger.userId)).toBe(4);

    const hypothesis = await addChallenge('HYPOTHESIS', 'TIMING', 'MEDIUM', []);

    await modClient.challenges.resolve({ challengeId: hypothesis.id });

    expect(await readTestUserScore(db, challenger.userId)).toBe(4);

    const fatal = await addChallenge('EVIDENCE', 'FATAL_MOAT', 'CRITICAL', [exhibit.id]);

    await modClient.challenges.confirmFatal({ challengeId: fatal.id });

    expect(await readTestUserScore(db, challenger.userId)).toBe(24);

    sqlite
      .prepare(
        `INSERT INTO precedents (id, case_id, author_id, name, outcome, summary, verification_status, created_at)
         VALUES ('prc_pub_1', ?, ?, 'Verified Launch', 'SHIPPED_ACTIVE', 'Verified launch.', 'VERIFIED', ?),
                ('prc_rej_1', ?, ?, 'Rejected Launch', 'SHIPPED_ACTIVE', 'Rejected claim.', 'REJECTED', ?)`,
      )
      .run(caseOne.id, author.userId, Date.now(), caseOne.id, author.userId, Date.now());

    const postProfile = (handle: string) =>
      fetch(`${serverUrl}/api/rpc/users/getByHandle`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ json: { handle } }),
      });

    const profileRes = await postProfile('@alice-dev');

    expect(profileRes.status).toBe(200);

    expect(profileRes.headers.get('cache-control')).toBe(
      'public, s-maxage=30, stale-while-revalidate=120',
    );

    const profile = await anonClient.users.getByHandle({ handle: 'alice-dev' });

    expect(profile.user.handle).toBe('alice-dev');

    expect(profile.user.reputationScore).toBe(4);

    expect('email' in profile.user).toBe(false);

    expect(profile.stats).toEqual({
      casesFiled: 2,
      dismissedCases: 2,
      verifiedExhibits: 1,
      fatalChallenges: 0,
      verifiedPrecedents: 1,
    });

    expect(profile.recentCases.map((item) => item.id)).not.toContain(hiddenCase.id);

    expect(profile.recentCases).toHaveLength(2);

    expect(profile.recentReputationEvents.length).toBeGreaterThanOrEqual(4);

    const challengerProfile = await anonClient.users.getByHandle({ handle: 'bob-scout' });

    expect(challengerProfile.stats.fatalChallenges).toBe(1);

    expect(challengerProfile.user.reputationScore).toBe(24);

    const missingRes = await postProfile('nobody-here');

    expect(missingRes.status).toBe(404);

    expect(missingRes.headers.get('cache-control') ?? '').not.toMatch(/public/i);
  });
});
