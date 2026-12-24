// @vitest-environment node
import type { createServer } from 'node:http';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../lib/auth.ts';
import { createDocketRpcClient } from '../lib/orpc-client.ts';
import { handleRpcRequest } from './orpc/handler.ts';
import {
  createBaseTestEnv,
  createTestRpcActor,
  startTestRpcServer,
} from './reputation-test-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const TEST_SECRET = 'test-moderation-guards-secret-0123456789ab';

const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

describe('moderation scope enforcement and soft-delete UPDATE guards', () => {
  it('enforces cases:read scope on modReadProcedure API keys while allowing scoped keys', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseTestEnv(d1, TEST_SECRET);

    const serverUrl = await startTestRpcServer(env, activeServers);

    const mod = await createTestRpcActor(env, serverUrl, 'scope-mod', 'mod', sqlite);

    const auth = createAuth({ ...env, BETTER_AUTH_URL: serverUrl });

    const writeOnlyKey = await auth.api.createApiKey({
      body: {
        name: 'mod-write-only',
        userId: mod.userId,
        permissions: { docket: ['cases:write'] },
      },
    });

    const writeOnlyClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${writeOnlyKey.key}` },
    });

    const scopedClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    for (const call of [
      () => writeOnlyClient.moderation.listPendingPrecedents({}),
      () => writeOnlyClient.moderation.listUnverifiedExhibits({}),
      () => writeOnlyClient.moderation.listHiddenContent({}),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 403 });
    }

    expect(await scopedClient.moderation.listPendingPrecedents({})).toEqual([]);

    expect(await scopedClient.moderation.listUnverifiedExhibits({})).toEqual([]);

    expect(await scopedClient.moderation.listHiddenContent({})).toEqual({
      cases: [],
      comments: [],
      rejectedPrecedents: [],
    });
  });

  it('rejects updates, hide, unhide, lifecycle transitions, dismiss, and reopen on soft-deleted rows', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseTestEnv(d1, TEST_SECRET);

    const serverUrl = await startTestRpcServer(env, activeServers);

    const author = await createTestRpcActor(env, serverUrl, 'del-author', 'user', sqlite);

    const mod = await createTestRpcActor(env, serverUrl, 'del-mod', 'mod', sqlite);

    const authorClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${author.apiKey}` },
    });

    const modClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${mod.apiKey}` },
    });

    const created = await authorClient.cases.create({
      title: 'Soft Deleted Guard Case',
      oneLiner: 'Ensure soft-deleted rows cannot be mutated or unhidden.',
      targetPersona: 'Moderators',
      category: 'security',
    });

    const comment = await authorClient.comments.add({
      caseId: created.id,
      bodyJson: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hidden comment.' }] }],
      },
    });

    await modClient.comments.hide({ commentId: comment.id });

    await modClient.cases.hide({ caseId: created.id, reason: 'Temporary review' });

    const nowMs = Date.now();

    sqlite.prepare('UPDATE comments SET deleted_at = ? WHERE id = ?').run(nowMs, comment.id);

    sqlite.prepare('UPDATE cases SET deleted_at = ? WHERE id = ?').run(nowMs, created.id);

    for (const call of [
      () => modClient.moderation.unhideCase({ caseId: created.id }),
      () => modClient.moderation.unhideComment({ commentId: comment.id }),
      () => modClient.cases.hide({ caseId: created.id, reason: 'Hide again' }),
      () => modClient.cases.update({ caseId: created.id, title: 'Updated Deleted Case' }),
      () => modClient.cases.setLifecycleState({ caseId: created.id, targetState: 'DISMISSED' }),
      () => modClient.cases.dismiss({ caseId: created.id }),
      () => modClient.cases.reopen({ caseId: created.id }),
    ]) {
      await expect(call()).rejects.toMatchObject({ status: 404 });
    }

    const makeRacyD1 = (targetCaseId: string) => {
      let armed = true;

      const wrapPrepared = (sql: string, stmt: ReturnType<typeof d1.prepare>) =>
        new Proxy(stmt, {
          get: (target, prop) => {
            if (prop === 'bind') {
              return (...args: unknown[]) => wrapPrepared(sql, target.bind(...args));
            }

            if ((prop === 'all' || prop === 'run' || prop === 'first' || prop === 'raw') && armed) {
              if (/^\s*update\s+"?cases"?\s+set\b/i.test(sql)) {
                armed = false;

                sqlite
                  .prepare('UPDATE cases SET deleted_at = ? WHERE id = ?')
                  .run(Date.now(), targetCaseId);
              }
            }

            const value = Reflect.get(target, prop, target);

            return typeof value === 'function' ? value.bind(target) : value;
          },
        });

      return new Proxy(d1, {
        get: (target, prop) => {
          if (prop === 'prepare') {
            return (sql: string) => wrapPrepared(sql, target.prepare(sql));
          }

          const value = Reflect.get(target, prop, target);

          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    };

    const callRpc = async (path: string, body: Record<string, unknown>, dbOverride = d1) =>
      handleRpcRequest(
        new Request(`${serverUrl}/api/rpc/${path}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${mod.apiKey}`,
          },
          body: JSON.stringify({ json: body }),
        }),
        { ...env, DB: dbOverride, BETTER_AUTH_URL: serverUrl },
      );

    const createLiveCase = async (title: string) =>
      modClient.cases.create({
        title,
        oneLiner: 'Verify UPDATE WHERE deleted_at IS NULL blocks concurrent soft-delete races.',
        targetPersona: 'Moderators',
        category: 'security',
      });

    const raceUpdateCase = await createLiveCase('Race Update Guard Case');

    expect(
      (
        await callRpc(
          'cases/update',
          { caseId: raceUpdateCase.id, title: 'Concurrent Update' },
          makeRacyD1(raceUpdateCase.id),
        )
      ).status,
    ).toBe(409);

    const raceDismissCase = await createLiveCase('Race Dismiss Guard Case');

    expect(
      (
        await callRpc(
          'cases/dismiss',
          { caseId: raceDismissCase.id },
          makeRacyD1(raceDismissCase.id),
        )
      ).status,
    ).toBe(409);

    const raceTransitionCase = await createLiveCase('Race Transition Guard Case');

    expect(
      (
        await callRpc(
          'cases/setLifecycleState',
          { caseId: raceTransitionCase.id, targetState: 'DISMISSED' },
          makeRacyD1(raceTransitionCase.id),
        )
      ).status,
    ).toBe(409);

    const raceReopenCase = await createLiveCase('Race Reopen Guard Case');

    await modClient.cases.dismiss({ caseId: raceReopenCase.id });

    expect(
      (await callRpc('cases/reopen', { caseId: raceReopenCase.id }, makeRacyD1(raceReopenCase.id)))
        .status,
    ).toBe(409);

    for (const [id, expectedTitle, expectedState] of [
      [raceUpdateCase.id, 'Race Update Guard Case', 'FILED'],
      [raceDismissCase.id, 'Race Dismiss Guard Case', 'FILED'],
      [raceTransitionCase.id, 'Race Transition Guard Case', 'FILED'],
      [raceReopenCase.id, 'Race Reopen Guard Case', 'DISMISSED'],
    ] as const) {
      const row = sqlite
        .prepare('SELECT title, lifecycle_state, deleted_at FROM cases WHERE id = ?')
        .get(id) as { title: string; lifecycle_state: string; deleted_at: number | null };

      expect(row.title).toBe(expectedTitle);
      expect(row.lifecycle_state).toBe(expectedState);
      expect(row.deleted_at).not.toBeNull();
    }
  });
});
