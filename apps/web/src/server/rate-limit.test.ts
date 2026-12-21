// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../db/index.ts';
import { createAuth } from '../lib/auth.ts';
import { resolveAuthActor } from './auth-context.ts';
import type { DocketEnv } from './env.ts';
import { consumeRateLimit } from './rate-limit.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

function seedUsers(sqlite: ReturnType<typeof createTestD1>['sqlite']) {
  const now = Date.now();

  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, handle, role, banned, reputation_score, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, 'user', 0, 0, ?, ?)`,
    )
    .run('u_1', 'User One', 'u1@example.org', 'userone', now, now);

  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, handle, role, banned, reputation_score, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, 'user', 0, 0, ?, ?)`,
    )
    .run('u_2', 'User Two', 'u2@example.org', 'usertwo', now, now);
}

function makeEnv(d1: DocketEnv['DB']) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
    BETTER_AUTH_URL: 'http://localhost:3000',
    ENABLE_SIGNUPS: 'true',
  } satisfies DocketEnv;
}

describe('unified root-account rate limiter', () => {
  it('shares one bucket across session cookie and multiple API keys for the same user', async () => {
    const { d1 } = createTestD1();

    const env = makeEnv(d1);

    const db = createDb(d1);

    const auth = createAuth(env);

    const signUpResponse = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'root@example.org',
          password: 'strong-password-12345',
          name: 'Root Actor',
        }),
      }),
    );

    expect(signUpResponse.status).toBe(200);

    const setCookie = signUpResponse.headers.get('set-cookie') ?? '';

    const cookieHeader = setCookie.split(';')[0] ?? '';

    const signUpPayload = (await signUpResponse.json()) as { user: { id: string } };

    const rootUserId = signUpPayload.user.id;

    const keyA = await auth.api.createApiKey({
      body: { name: 'agent-a', userId: rootUserId, permissions: { docket: ['cases:write'] } },
    });

    const keyB = await auth.api.createApiKey({
      body: { name: 'agent-b', userId: rootUserId, permissions: { docket: ['mcp:write'] } },
    });

    const sessionActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', { headers: { cookie: cookieHeader } }),
      env,
    );

    const apiKeyAActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', { headers: { 'x-api-key': keyA.key } }),
      env,
    );

    const apiKeyBActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', {
        headers: { authorization: `Bearer ${keyB.key}` },
      }),
      env,
    );

    expect(sessionActor?.via).toBe('session');
    expect(apiKeyAActor?.via).toBe('api_key');
    expect(apiKeyBActor?.via).toBe('api_key');
    expect(sessionActor?.user.id).toBe(rootUserId);
    expect(apiKeyAActor?.user.id).toBe(rootUserId);
    expect(apiKeyBActor?.user.id).toBe(rootUserId);

    const nowMs = 1_767_225_600_000;

    const r1 = await consumeRateLimit(db, {
      userId: sessionActor!.user.id,
      action: 'case:create',
      limit: 3,
      windowSeconds: 60,
      nowMs,
    });

    const r2 = await consumeRateLimit(db, {
      userId: apiKeyAActor!.user.id,
      action: 'case:create',
      limit: 3,
      windowSeconds: 60,
      nowMs: nowMs + 1000,
    });

    const r3 = await consumeRateLimit(db, {
      userId: apiKeyBActor!.user.id,
      action: 'case:create',
      limit: 3,
      windowSeconds: 60,
      nowMs: nowMs + 2000,
    });

    const r4 = await consumeRateLimit(db, {
      userId: sessionActor!.user.id,
      action: 'case:create',
      limit: 3,
      windowSeconds: 60,
      nowMs: nowMs + 3000,
    });

    expect(r1).toEqual({ allowed: true, remaining: 2, resetAt: nowMs + 60_000 });
    expect(r2).toEqual({ allowed: true, remaining: 1, resetAt: nowMs + 60_000 });
    expect(r3).toEqual({ allowed: true, remaining: 0, resetAt: nowMs + 60_000 });
    expect(r4).toEqual({ allowed: false, remaining: 0, resetAt: nowMs + 60_000 });
  });

  it('isolates different users and different actions cleanly', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUsers(sqlite);

    const db = createDb(d1);

    const nowMs = 1_767_225_600_000;

    for (let i = 0; i < 2; i += 1) {
      const res = await consumeRateLimit(db, {
        userId: 'u_1',
        action: 'exhibit:add',
        limit: 2,
        windowSeconds: 60,
        nowMs,
      });

      expect(res.allowed).toBe(true);
    }

    const blockedU1 = await consumeRateLimit(db, {
      userId: 'u_1',
      action: 'exhibit:add',
      limit: 2,
      windowSeconds: 60,
      nowMs,
    });

    expect(blockedU1.allowed).toBe(false);

    const allowedU2 = await consumeRateLimit(db, {
      userId: 'u_2',
      action: 'exhibit:add',
      limit: 2,
      windowSeconds: 60,
      nowMs,
    });

    expect(allowedU2).toEqual({ allowed: true, remaining: 1, resetAt: nowMs + 60_000 });

    const allowedOtherAction = await consumeRateLimit(db, {
      userId: 'u_1',
      action: 'comment:add',
      limit: 2,
      windowSeconds: 60,
      nowMs,
    });

    expect(allowedOtherAction).toEqual({ allowed: true, remaining: 1, resetAt: nowMs + 60_000 });
  });

  it('enforces exact limit under concurrent bursts and resets cleanly on window rollover', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUsers(sqlite);

    const db = createDb(d1);

    const baseMs = 1_767_225_600_000;

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        consumeRateLimit(db, {
          userId: 'u_1',
          action: 'mcp:write',
          limit: 3,
          windowSeconds: 60,
          nowMs: baseMs,
        }),
      ),
    );

    expect(results.filter((r) => r.allowed)).toHaveLength(3);
    expect(results.filter((r) => !r.allowed)).toHaveLength(5);

    const rolled = await consumeRateLimit(db, {
      userId: 'u_1',
      action: 'mcp:write',
      limit: 3,
      windowSeconds: 60,
      nowMs: baseMs + 60_000,
    });

    expect(rolled).toEqual({ allowed: true, remaining: 2, resetAt: baseMs + 120_000 });
  });

  it('blocks immediately when limit is zero or negative', async () => {
    const { sqlite, d1 } = createTestD1();

    seedUsers(sqlite);

    const db = createDb(d1);

    const nowMs = 1_767_225_600_000;

    const res = await consumeRateLimit(db, {
      userId: 'u_1',
      action: 'eval:trigger',
      limit: 0,
      windowSeconds: 60,
      nowMs,
    });

    expect(res).toEqual({ allowed: false, remaining: 0, resetAt: nowMs + 60_000 });
  });
});
