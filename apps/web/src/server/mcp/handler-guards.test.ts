// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../../lib/auth.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { handleMcpRequest } from './handler.ts';

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-mcp-guards-0123456789abcdef0123456789',
    BETTER_AUTH_URL: 'https://docket.example.test',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
    ...overrides,
  } satisfies DocketEnv;
}

let nextIpOctet = 100;

async function createActor(
  env: DocketEnv,
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
  email: string,
  opts?: { banned?: boolean },
) {
  const auth = createAuth(env);

  nextIpOctet += 1;

  const signUp = await auth.handler(
    new Request(`${env.BETTER_AUTH_URL}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'cf-connecting-ip': `198.51.100.${nextIpOctet}`,
      },
      body: JSON.stringify({
        email,
        password: 'strong-password-12345',
        name: email.split('@')[0] ?? 'GuardUser',
      }),
    }),
  );

  expect(signUp.status).toBe(200);

  const cookie = (signUp.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  const payload = (await signUp.json()) as { user: { id: string } };

  const key = await auth.api.createApiKey({
    body: {
      name: `${email}-key`,
      userId: payload.user.id,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  if (opts?.banned) {
    sqlite.prepare('UPDATE user SET banned = 1 WHERE id = ?').run(payload.user.id);
  }

  return { userId: payload.user.id, cookie, apiKey: key.key };
}

function wrapCountingD1(base: DocketEnv['DB']) {
  let queryCount = 0;

  const wrapped = new Proxy(base as unknown as Record<string, unknown>, {
    get(target, prop, receiver) {
      if (prop === 'prepare') {
        return (query: string) => {
          queryCount += 1;

          return (target.prepare as (sql: string) => unknown)(query);
        };
      }

      return Reflect.get(target, prop, receiver);
    },
  }) as unknown as DocketEnv['DB'];

  return {
    d1: wrapped,
    reset: () => {
      queryCount = 0;
    },
    getCount: () => queryCount,
  };
}

describe('remote /api/mcp security guards and batch hydration', () => {
  it('hydrates docket_search_kill_log in at most 6 D1 queries and excludes hidden cases and comments', async () => {
    const { sqlite, d1: rawD1 } = createTestD1();

    const counter = wrapCountingD1(rawD1);

    const env = createBaseEnv(counter.d1);

    const author = await createActor(env, sqlite, 'batch@example.org');

    const now = Date.now();

    for (let i = 1; i <= 5; i += 1) {
      sqlite
        .prepare(
          `INSERT INTO cases (
             id, slug, author_id, title, one_liner, target_persona, category,
             body_json, body_text, lifecycle_state, quality_tier, heat_score,
             hidden_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'devtools', '{}', 'body', 'DISMISSED', 'STRESS_TESTED', ?, ?, ?, ?)`,
        )
        .run(
          `case_k_${i}`,
          `killed-batch-${i}`,
          author.userId,
          `Dismissed Batch Tool ${i}`,
          `Summary for dismissed batch validation tool ${i}.`,
          'Developers',
          i,
          i === 5 ? now : null,
          now + i,
          now + i,
        );

      sqlite
        .prepare(
          `INSERT INTO exhibits (
             id, case_id, author_id, signal_type, source_url, excerpt_text,
             snapshot_sha256, verification_status, captured_at, created_at
           ) VALUES (?, ?, ?, 'USER_COMPLAINT', 'https://example.com/e', ?, ?, 'VERIFIED', ?, ?)`,
        )
        .run(`exh_k_${i}`, `case_k_${i}`, author.userId, `Excerpt ${i}`, 'c'.repeat(64), now, now);

      sqlite
        .prepare(
          `INSERT INTO comments (
             id, case_id, author_id, body_json, body_text, hidden_at, created_at, updated_at
           ) VALUES (?, ?, ?, '{}', ?, ?, ?, ?)`,
        )
        .run(
          `cmt_k_${i}`,
          `case_k_${i}`,
          author.userId,
          i === 1 ? 'Hidden moderation comment' : `Public comment ${i}`,
          i === 1 ? now : null,
          now,
          now,
        );
    }

    counter.reset();

    const response = await handleMcpRequest(
      new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'docket_search_kill_log',
            arguments: { limit: 10 },
          },
        }),
      }),
      env,
    );

    expect(response.status).toBe(200);

    expect(counter.getCount()).toBeLessThanOrEqual(6);

    const rpc = (await response.json()) as {
      result: { content: Array<{ text: string }> };
    };

    const payload = JSON.parse(rpc.result.content[0]!.text) as {
      items: Array<{
        id: string;
        exhibits: Array<{ id: string }>;
        comments: Array<{ id: string }>;
      }>;
    };

    expect(payload.items).toHaveLength(4);

    expect(payload.items.some((item) => item.id === 'case_k_5')).toBe(false);

    const case1 = payload.items.find((item) => item.id === 'case_k_1');

    expect(case1?.exhibits).toHaveLength(1);

    expect(case1?.comments).toHaveLength(0);
  });

  it('rejects oversized streamed bodies with 413 even when Content-Length is omitted', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1);

    let chunksSent = 0;

    let cancelled = false;

    const oversizedStream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksSent += 1;

        controller.enqueue(new Uint8Array(32 * 1024).fill(97));

        if (chunksSent >= 10) {
          controller.close();
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    const request = new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: oversizedStream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });

    const response = await handleMcpRequest(request, env);

    expect(response.status).toBe(413);

    expect(response.headers.get('cache-control')).toBe('private, no-store');

    expect(cancelled).toBe(true);

    expect(chunksSent).toBeLessThan(10);
  });

  it('rejects browser-session writes with 403, banned sessions with 403, and avoids caching invalid Bearer reads', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const active = await createActor(env, sqlite, 'session-active@example.org');

    const banned = await createActor(env, sqlite, 'session-banned@example.org', { banned: true });

    const writeBody = JSON.stringify({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'docket_file_case',
        arguments: {
          title: 'Browser Session Write Attempt',
          oneLiner: 'Remote MCP write calls must require an API key.',
          targetPersona: 'Reviewers',
          category: 'security',
        },
      },
    });

    const sessionWriteRes = await handleMcpRequest(
      new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: active.cookie,
          origin: env.BETTER_AUTH_URL!,
        },
        body: writeBody,
      }),
      env,
    );

    expect(sessionWriteRes.status).toBe(403);

    const bannedSessionRes = await handleMcpRequest(
      new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: banned.cookie,
          origin: env.BETTER_AUTH_URL!,
        },
        body: writeBody,
      }),
      env,
    );

    expect(bannedSessionRes.status).toBe(403);

    const invalidBearerReadRes = await handleMcpRequest(
      new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer dk_invalid_revoked_token',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'docket_search_cases',
            arguments: { limit: 5 },
          },
        }),
      }),
      env,
    );

    expect(invalidBearerReadRes.status).toBe(200);

    expect(invalidBearerReadRes.headers.get('cache-control')).toBe('private, no-store');
  });
});
