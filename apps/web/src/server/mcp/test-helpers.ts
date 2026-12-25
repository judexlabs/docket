import { expect } from 'vite-plus/test';
import { createAuth } from '../../lib/auth.ts';
import type { DocketEnv } from '../env.ts';
import { createTestUserSession } from '../test-auth-helpers.ts';
import type { createTestD1 } from '../test-sqlite-d1.ts';
import { handleMcpRequest } from './handler.ts';

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-mcp-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: 'https://docket.example.test',
    ENABLE_SIGNUPS: 'true',
    MAINTENANCE_READ_ONLY: 'false',
    ...overrides,
  } satisfies DocketEnv;
}

export async function createTestUserWithKey(
  env: DocketEnv,
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
  email: string,
  scopes: string[],
  opts?: { banned?: boolean },
) {
  const session = await createTestUserSession(
    env,
    {
      email,
      name: email.split('@')[0] ?? 'Tester',
      ...(opts?.banned ? { banned: true } : {}),
    },
    sqlite,
  );

  const auth = createAuth(env);

  const key = await auth.api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: session.userId,
      permissions: { docket: scopes },
    },
  });

  return { userId: session.userId, cookie: session.cookie, apiKey: key.key };
}

export function mcpPost(env: DocketEnv, body: unknown, headers: Record<string, string> = {}) {
  return handleMcpRequest(
    new Request(`${env.BETTER_AUTH_URL}/api/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    }),
    env,
  );
}

export function parseToolText(rpc: JsonRpcResponse) {
  const content = rpc.result?.content as Array<{ type: string; text: string }> | undefined;

  const first = content?.[0];

  if (!first) {
    throw new Error('Expected MCP tool response content[0].');
  }

  expect(first.type).toBe('text');

  return JSON.parse(first.text) as Record<string, unknown>;
}
