// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ChallengeBasis, PrecedentOutcome } from '@judexlabs/docket-protocol';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { reputationEvents, user as userTable } from '../db/schema.ts';
import { createAuth } from '../lib/auth.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import type { DocketEnv } from './env.ts';
import type { ExhibitVerificationResult } from './exhibit-fetcher.ts';
import { handleRpcRequest } from './orpc/handler.ts';
import { persistExhibitVerificationResult } from './persist-exhibit.ts';
import {
  awardChallengeReputation,
  awardHonestSelfDismissReputation,
  awardPrecedentVerifiedReputation,
  syncCaseVoteReputation,
  syncExhibitVerificationReputation,
} from './reputation.ts';
import { createTestUserSession } from './test-auth-helpers.ts';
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

function createBaseEnv(d1: DocketEnv['DB']) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-reputation-secret-0123456789abcdef012345',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
  } satisfies DocketEnv;
}

async function startRpcServer(env: DocketEnv) {
  let serverUrl = '';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) chunks.push(Buffer.from(chunk));

    const headers = new Headers();

    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    }

    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);

    const response = await handleRpcRequest(
      new Request(`${serverUrl}${req.url ?? '/'}`, { method: req.method, headers, body }),
      { ...env, BETTER_AUTH_URL: serverUrl },
    );

    res.statusCode = response.status;

    response.headers.forEach((v, k) => res.setHeader(k, v));

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  activeServers.push(server);

  return serverUrl;
}

function seedUser(sqlite: ReturnType<typeof createTestD1>['sqlite'], id: string, handle: string) {
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, handle, reputation_score, role, banned, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, 0, 'user', 0, ?, ?)`,
    )
    .run(id, handle, `${handle}@example.org`, handle, NOW, NOW);
}

async function readScore(db: ReturnType<typeof createDb>, userId: string) {
  const [row] = await db
    .select({ reputationScore: userTable.reputationScore })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);

  return row?.reputationScore ?? null;
}

async function createActor(
  env: DocketEnv,
  serverUrl: string,
  email: string,
  handle: string,
  role: 'user' | 'mod',
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(
    runtimeEnv,
    { email, name: handle.toUpperCase(), handle, ...(role === 'mod' ? { role: 'mod' } : {}) },
    sqlite,
  );

  const auth = createAuth(runtimeEnv);

  const key = await auth.api.createApiKey({
    body: {
      name: `${handle}-agent`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, handle, apiKey: key.key };
}

describe('reputation engine unit rules and anti-farming guards', () => {
  it('applies idempotent exhibit verification deltas across VERIFIED and UNVERIFIED flips', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedUser(sqlite, 'usr_exh', 'exh-author');

    const steps: Array<[boolean, number]> = [
      [false, 0],
      [true, 5],
      [true, 0],
      [false, -5],
      [false, 0],
      [true, 5],
    ];

    for (const [index, [verified, expected]] of steps.entries()) {
      const delta = await syncExhibitVerificationReputation(db, {
        exhibitId: 'exh_1',
        authorId: 'usr_exh',
        verified,
        nowMs: NOW + index,
      });

      expect(delta).toBe(expected);
    }

    expect(await readScore(db, 'usr_exh')).toBe(5);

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

    seedUser(sqlite, 'usr_author', 'case-author');

    seedUser(sqlite, 'usr_challenger', 'challenger');

    const casesToRun: Array<
      [string, string, 'ADDRESSED' | 'CONFIRMED_FATAL', boolean, ChallengeBasis, number]
    > = [
      ['chl_self', 'usr_author', 'ADDRESSED', true, 'EVIDENCE', 0],
      ['chl_hyp', 'usr_challenger', 'ADDRESSED', true, 'HYPOTHESIS', 0],
      ['chl_unv', 'usr_challenger', 'ADDRESSED', false, 'EVIDENCE', 0],
      ['chl_ok', 'usr_challenger', 'ADDRESSED', true, 'EVIDENCE', 4],
      ['chl_ok', 'usr_challenger', 'ADDRESSED', true, 'EVIDENCE', 0],
      ['chl_fatal_self', 'usr_author', 'CONFIRMED_FATAL', false, 'EVIDENCE', 0],
      ['chl_fatal_ok', 'usr_challenger', 'CONFIRMED_FATAL', false, 'EVIDENCE', 20],
      ['chl_fatal_ok', 'usr_challenger', 'CONFIRMED_FATAL', false, 'EVIDENCE', 0],
    ];

    for (const [
      index,
      [challengeId, challengerId, kind, hasVerifiedLinkedExhibit, basis, expected],
    ] of casesToRun.entries()) {
      const delta = await awardChallengeReputation(db, {
        challengeId,
        challengerId,
        caseAuthorId: 'usr_author',
        kind,
        hasVerifiedLinkedExhibit,
        basis,
        nowMs: NOW + index,
      });

      expect(delta).toBe(expected);
    }

    expect(await readScore(db, 'usr_author')).toBe(0);

    expect(await readScore(db, 'usr_challenger')).toBe(24);
  });

  it('requires reason >= 20 chars and activity for HONEST_SELF_DISMISS and terminal outcome for PRECEDENT_VERIFIED', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedUser(sqlite, 'usr_builder', 'builder');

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

    expect(await readScore(db, 'usr_builder')).toBe(55);
  });

  it('tracks vote deltas, ignores self-votes, clamps net per-case vote rep to [-10, +50], and floors score at 0', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    seedUser(sqlite, 'usr_owner', 'owner');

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

    expect(await readScore(db, 'usr_owner')).toBe(0);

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

    const env = createBaseEnv(d1);

    const serverUrl = await startRpcServer(env);

    const [author, challenger, mod] = await Promise.all([
      createActor(env, serverUrl, 'alice@example.org', 'alice-dev', 'user', sqlite),
      createActor(env, serverUrl, 'bob@example.org', 'bob-scout', 'user', sqlite),
      createActor(env, serverUrl, 'mod@example.org', 'docket-mod', 'mod', sqlite),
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

    expect(await readScore(db, author.userId)).toBe(5);

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'UNVERIFIED' });

    expect(await readScore(db, author.userId)).toBe(0);

    await modClient.exhibits.verify({ exhibitId: exhibit.id, verificationStatus: 'VERIFIED' });

    expect(await readScore(db, author.userId)).toBe(5);

    await authorClient.cases.vote({ caseId: caseOne.id, value: 1 });

    await challengerClient.cases.vote({ caseId: caseOne.id, value: 1 });

    expect(await readScore(db, author.userId)).toBe(6);

    await challengerClient.cases.vote({ caseId: caseOne.id, value: -1 });

    expect(await readScore(db, author.userId)).toBe(4);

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

    await challengerClient.challenges.resolve({ challengeId: addressed.id });

    expect(await readScore(db, challenger.userId)).toBe(4);

    const hypothesis = await addChallenge('HYPOTHESIS', 'TIMING', 'MEDIUM', []);

    await challengerClient.challenges.resolve({ challengeId: hypothesis.id });

    expect(await readScore(db, challenger.userId)).toBe(4);

    const fatal = await addChallenge('EVIDENCE', 'FATAL_MOAT', 'CRITICAL', [exhibit.id]);

    await modClient.challenges.confirmFatal({ challengeId: fatal.id });

    expect(await readScore(db, challenger.userId)).toBe(24);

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
