// @vitest-environment node
import type { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import { hydratePublicCasesBatch } from './mcp/hydrate.ts';
import {
  createBaseTestEnv,
  createTestRpcActor,
  readTestUserScore,
  startTestRpcServer,
} from './reputation-test-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const TEST_SECRET = 'test-moderation-secret-0123456789abcdef0123';

const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe('precedent verification flow, moderation router, and exhibit mod override', () => {
  it('keeps regular user precedents PENDING without altering case aggregates or awarding rep, then promotes on mod verify', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseTestEnv(d1, TEST_SECRET);

    const serverUrl = await startTestRpcServer(env, activeServers);

    const author = await createTestRpcActor(env, serverUrl, 'prec-user', 'user', sqlite);

    const contributor = await createTestRpcActor(env, serverUrl, 'prec-contrib', 'user', sqlite);

    const mod = await createTestRpcActor(env, serverUrl, 'prec-mod', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const contributorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${contributor.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Automated Schema Drift Alerting',
      oneLiner: 'Detect breaking upstream webhook payload changes before incidents hit prod.',
      targetPersona: 'Backend engineering leads',
      category: 'devtools',
    });

    const pending = await contributorClient.precedents.add({
      caseId: created.id,
      name: 'SchemaWatch CLI',
      repoUrl: 'https://github.com/example/schemawatch',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Shipped publicly and actively alerting on webhook schema regressions.',
    });

    expect(pending.verificationStatus).toBe('PENDING');
    expect(pending.verifiedBy).toBeNull();
    expect(pending.verifiedAt).toBeNull();

    const beforeVerify = await authorClient.cases.getBySlug({ slug: created.slug });

    expect(beforeVerify.precedentCount).toBe(0);
    expect(beforeVerify.qualityTier).toBe('UNVERIFIED');
    expect(beforeVerify.lifecycleState).toBe('FILED');

    const db = createDb(d1);

    expect(await readTestUserScore(db, contributor.userId)).toBe(0);

    await expect(
      authorClient.precedents.verify({ precedentId: pending.id, status: 'VERIFIED' }),
    ).rejects.toMatchObject({ status: 403 });

    const pendingQueue = await modClient.moderation.listPendingPrecedents({});

    expect(pendingQueue).toHaveLength(1);

    expect(pendingQueue[0]).toMatchObject({
      id: pending.id,
      caseSlug: created.slug,
      caseTitle: created.title,
      authorHandle: 'prec-contrib',
      verificationStatus: 'PENDING',
    });

    const verified = await modClient.precedents.verify({
      precedentId: pending.id,
      status: 'VERIFIED',
    });

    expect(verified.verificationStatus).toBe('VERIFIED');
    expect(verified.verifiedBy).toBe(mod.userId);
    expect(verified.verifiedAt).not.toBeNull();

    const afterVerify = await authorClient.cases.getBySlug({ slug: created.slug });

    expect(afterVerify.lifecycleState).toBe('PRECEDENT');
    expect(afterVerify.precedentCount).toBe(1);
    expect(afterVerify.qualityTier).toBe('PRECEDENT_BACKED');

    expect(await readTestUserScore(db, contributor.userId)).toBe(15);

    const secondMod = await createTestRpcActor(env, serverUrl, 'prec-mod-2', 'mod', sqlite);

    const secondModClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${secondMod.apiKey}` },
    });

    await expect(
      secondModClient.precedents.verify({ precedentId: pending.id, status: 'VERIFIED' }),
    ).rejects.toMatchObject({ status: 409 });

    await expect(
      secondModClient.precedents.verify({ precedentId: pending.id, status: 'REJECTED' }),
    ).rejects.toMatchObject({ status: 409 });

    const [stillVerified] = await modClient.precedents.listByCase({ caseId: created.id });

    expect(stillVerified?.verificationStatus).toBe('VERIFIED');
    expect(stillVerified?.verifiedBy).toBe(mod.userId);
    expect(stillVerified?.verifiedAt).toBe(verified.verifiedAt);

    expect(await readTestUserScore(db, contributor.userId)).toBe(15);

    const modCase = await authorClient.cases.create({
      title: 'Edge Cron Audit Trail',
      oneLiner: 'Capture deterministic execution receipts for scheduled serverless tasks.',
      targetPersona: 'Platform operators',
      category: 'infra',
    });

    const modPrecedent = await modClient.precedents.add({
      caseId: modCase.id,
      name: 'CronReceipt',
      outcome: 'SHUTDOWN_CONFIRMED_KILL',
      summary: 'Shut down after cloud vendors shipped native scheduled event receipts.',
    });

    expect(modPrecedent.verificationStatus).toBe('VERIFIED');
    expect(modPrecedent.verifiedBy).toBe(mod.userId);
    expect(modPrecedent.verifiedAt).not.toBeNull();

    const afterModAdd = await modClient.cases.getBySlug({ slug: modCase.slug });

    expect(afterModAdd.lifecycleState).toBe('PRECEDENT');
    expect(afterModAdd.precedentCount).toBe(1);
    expect(afterModAdd.qualityTier).toBe('PRECEDENT_BACKED');

    expect(await readTestUserScore(db, mod.userId)).toBe(15);
  });

  it('hides REJECTED precedents from public queries and MCP hydration while keeping them visible to mod and author', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseTestEnv(d1, TEST_SECRET);

    const serverUrl = await startTestRpcServer(env, activeServers);

    const author = await createTestRpcActor(env, serverUrl, 'rej-author', 'user', sqlite);

    const submitter = await createTestRpcActor(env, serverUrl, 'rej-submit', 'user', sqlite);

    const other = await createTestRpcActor(env, serverUrl, 'rej-other', 'user', sqlite);

    const mod = await createTestRpcActor(env, serverUrl, 'rej-mod', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const submitterClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${submitter.apiKey}` },
    });

    const otherClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${other.apiKey}` },
    });

    const anonClient = createDocketRpcClient({ baseUrl: serverUrl });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Local Font Subsetting Pipeline',
      oneLiner: 'Generate deterministic minimal font subsets during static site builds.',
      targetPersona: 'Frontend engineers',
      category: 'devtools',
    });

    const bogus = await submitterClient.precedents.add({
      caseId: created.id,
      name: 'Unrelated Fork',
      outcome: 'SHIPPED_ACTIVE',
      summary: 'Claims to solve this problem but is an unrelated placeholder link.',
    });

    const rejected = await modClient.precedents.verify({
      precedentId: bogus.id,
      status: 'REJECTED',
    });

    expect(rejected.verificationStatus).toBe('REJECTED');

    const anonDossier = await anonClient.cases.getBySlug({ slug: created.slug });

    expect(anonDossier.precedents).toHaveLength(0);
    expect(anonDossier.precedentCount).toBe(0);
    expect(anonDossier.qualityTier).toBe('UNVERIFIED');

    const otherDossier = await otherClient.cases.getBySlug({ slug: created.slug });

    expect(otherDossier.precedents).toHaveLength(0);

    const [anonList, otherList] = await Promise.all([
      anonClient.precedents.listByCase({ caseId: created.id }),
      otherClient.precedents.listByCase({ caseId: created.id }),
    ]);

    expect(anonList).toHaveLength(0);
    expect(otherList).toHaveLength(0);

    const submitterDossier = await submitterClient.cases.getBySlug({ slug: created.slug });

    expect(submitterDossier.precedents).toHaveLength(1);
    expect(submitterDossier.precedents[0]?.id).toBe(bogus.id);

    const submitterList = await submitterClient.precedents.listByCase({ caseId: created.id });

    expect(submitterList).toHaveLength(1);

    const modDossier = await modClient.cases.getBySlug({ slug: created.slug });

    expect(modDossier.precedents).toHaveLength(1);

    const modList = await modClient.precedents.listByCase({ caseId: created.id });

    expect(modList).toHaveLength(1);

    const hiddenContent = await modClient.moderation.listHiddenContent({});

    expect(hiddenContent.rejectedPrecedents).toHaveLength(1);
    expect(hiddenContent.rejectedPrecedents[0]?.id).toBe(bogus.id);

    const db = createDb(d1);

    const listResult = await anonClient.cases.list({});

    const hydrated = await hydratePublicCasesBatch(db, listResult.items);

    const targetHydrated = hydrated.find((item) => item.id === created.id);

    expect(targetHydrated?.precedents).toHaveLength(0);
  });

  it('enforces mod/admin authorization on moderationRouter, lists unverified/mismatched exhibits, restores hidden content, and preserves excerptMatchStatus on exhibits.verify', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseTestEnv(d1, TEST_SECRET);

    const serverUrl = await startTestRpcServer(env, activeServers);

    const author = await createTestRpcActor(env, serverUrl, 'mod-author', 'user', sqlite);

    const mod = await createTestRpcActor(env, serverUrl, 'mod-admin', 'mod', sqlite);

    const anonClient = createDocketRpcClient({ baseUrl: serverUrl });

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Zero Config Webhook Replay',
      oneLiner: 'Replay failed third-party webhook payloads locally with deterministic headers.',
      targetPersona: 'SaaS backend engineers',
      category: 'devtools',
    });

    const exhibit = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/webhook-thread',
      excerptText: 'Exact quote that was not found in the static HTML shell.',
    });

    sqlite
      .prepare(
        `UPDATE exhibits
         SET verification_status = 'UNVERIFIED',
             excerpt_match_status = 'MISMATCH',
             excerpt_match_score = 0.25,
             fetched_preview = 'JavaScript is required to view this discussion thread.',
             verification_note = 'EXCERPT_MISMATCH'
         WHERE id = ?`,
      )
      .run(exhibit.id);

    const pendingMismatch = await authorClient.exhibits.add({
      caseId: created.id,
      signalType: 'OPEN_ISSUE',
      sourceUrl: 'https://example.com/issue-mismatch',
      excerptText: 'Mismatch snippet while status still pending.',
    });

    sqlite
      .prepare(
        `UPDATE exhibits
         SET verification_status = 'PENDING',
             excerpt_match_status = 'MISMATCH',
             fetched_preview = 'Unrelated boilerplate text.'
         WHERE id = ?`,
      )
      .run(pendingMismatch.id);

    const comment = await authorClient.comments.add({
      caseId: created.id,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Temporary note.' }] }],
      },
    });

    await modClient.comments.hide({ commentId: comment.id });

    await modClient.cases.hide({ caseId: created.id, reason: 'Reviewing policy compliance' });

    for (const call of [
      () => anonClient.moderation.listPendingPrecedents({}),
      () => anonClient.moderation.listUnverifiedExhibits({}),
      () => anonClient.moderation.listHiddenContent({}),
      () => anonClient.moderation.unhideCase({ caseId: created.id }),
      () => anonClient.moderation.unhideComment({ commentId: comment.id }),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 401 });
    }

    for (const call of [
      () => authorClient.moderation.listPendingPrecedents({}),
      () => authorClient.moderation.listUnverifiedExhibits({}),
      () => authorClient.moderation.listHiddenContent({}),
      () => authorClient.moderation.unhideCase({ caseId: created.id }),
      () => authorClient.moderation.unhideComment({ commentId: comment.id }),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 403 });
    }

    const exhibitQueue = await modClient.moderation.listUnverifiedExhibits({});

    expect(exhibitQueue.map((row) => row.id).sort()).toEqual(
      [exhibit.id, pendingMismatch.id].sort(),
    );

    const queuedTarget = exhibitQueue.find((row) => row.id === exhibit.id);

    expect(queuedTarget).toMatchObject({
      caseSlug: created.slug,
      caseTitle: created.title,
      authorHandle: 'mod-author',
      excerptText: 'Exact quote that was not found in the static HTML shell.',
      fetchedPreview: 'JavaScript is required to view this discussion thread.',
      excerptMatchStatus: 'MISMATCH',
      verificationNote: 'EXCERPT_MISMATCH',
    });

    const overridden = await modClient.exhibits.verify({
      exhibitId: exhibit.id,
      verificationStatus: 'VERIFIED',
    });

    expect(overridden.verificationStatus).toBe('VERIFIED');
    expect(overridden.excerptMatchStatus).toBe('MISMATCH');

    expect(overridden.fetchedPreview).toBe(
      'JavaScript is required to view this discussion thread.',
    );

    expect(overridden.verificationNote).toBe('MOD_OVERRIDE');

    const exhibitQueueAfterOverride = await modClient.moderation.listUnverifiedExhibits({});

    expect(exhibitQueueAfterOverride.map((row) => row.id)).toEqual([pendingMismatch.id]);

    const hidden = await modClient.moderation.listHiddenContent({});

    expect(hidden.cases).toHaveLength(1);

    expect(hidden.cases[0]).toMatchObject({
      id: created.id,
      slug: created.slug,
      hiddenReason: 'Reviewing policy compliance',
      authorHandle: 'mod-author',
    });

    expect(hidden.comments).toHaveLength(1);

    expect(hidden.comments[0]).toMatchObject({
      id: comment.id,
      caseSlug: created.slug,
      bodyText: 'Temporary note.',
      authorHandle: 'mod-author',
    });

    await expect(anonClient.cases.getBySlug({ slug: created.slug })).rejects.toMatchObject({
      status: 404,
    });

    const restoredCase = await modClient.moderation.unhideCase({ caseId: created.id });

    expect(restoredCase.hiddenAt).toBeNull();
    expect(restoredCase.hiddenReason).toBeNull();

    const afterCaseRestore = await anonClient.cases.getBySlug({ slug: created.slug });

    expect(afterCaseRestore.id).toBe(created.id);
    expect(afterCaseRestore.commentCount).toBe(0);
    expect(afterCaseRestore.comments).toHaveLength(0);

    const restoredComment = await modClient.moderation.unhideComment({ commentId: comment.id });

    expect(restoredComment.hiddenAt).toBeNull();

    const afterCommentRestore = await anonClient.cases.getBySlug({ slug: created.slug });

    expect(afterCommentRestore.commentCount).toBe(1);
    expect(afterCommentRestore.comments).toHaveLength(1);
  });
});
