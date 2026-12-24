import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import type { createDb } from '../db/index.ts';
import { user as userTable } from '../db/schema.ts';
import { createAuth } from '../lib/auth.ts';
import type { DocketEnv } from './env.ts';
import { handleRpcRequest } from './orpc/handler.ts';
import { createTestUserSession } from './test-auth-helpers.ts';
import type { createTestD1 } from './test-sqlite-d1.ts';

export function createBaseTestEnv(d1: DocketEnv['DB'], secret: string) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
  } satisfies DocketEnv;
}

export async function startTestRpcServer(
  env: DocketEnv,
  activeServers: Array<ReturnType<typeof createServer>>,
) {
  let serverUrl = '';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) {
      chunks.push(Buffer.from(chunk));
    }

    const headers = new Headers();

    for (const [k, v] of Object.entries(req.headers)) {
      if (v !== undefined) {
        headers.set(k, Array.isArray(v) ? v.join(', ') : v);
      }
    }

    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks);

    const response = await handleRpcRequest(
      new Request(`${serverUrl}${req.url ?? '/'}`, { method: req.method, headers, body }),
      { ...env, BETTER_AUTH_URL: serverUrl },
    );

    res.statusCode = response.status;

    response.headers.forEach((v, k) => {
      res.setHeader(k, v);
    });

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  activeServers.push(server);

  return serverUrl;
}

export async function createTestRpcActor(
  env: DocketEnv,
  serverUrl: string,
  handle: string,
  role: 'user' | 'mod',
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(
    runtimeEnv,
    {
      email: `${handle}@example.org`,
      name: handle.toUpperCase(),
      handle,
      ...(role === 'mod' ? { role: 'mod' } : {}),
    },
    sqlite,
  );

  const key = await createAuth(runtimeEnv).api.createApiKey({
    body: {
      name: `${handle}-agent`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, apiKey: key.key };
}

export async function readTestUserScore(db: ReturnType<typeof createDb>, userId: string) {
  const [row] = await db
    .select({ reputationScore: userTable.reputationScore })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);

  return row?.reputationScore ?? null;
}

export function seedPlainTestUser(
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
  id: string,
  handle: string,
  nowMs: number,
  reputationScore = 0,
) {
  sqlite
    .prepare(
      `INSERT INTO user (id, name, email, email_verified, handle, reputation_score, role, banned, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, 'user', 0, ?, ?)`,
    )
    .run(id, handle, `${handle}@example.org`, handle, reputationScore, nowMs, nowMs);
}
