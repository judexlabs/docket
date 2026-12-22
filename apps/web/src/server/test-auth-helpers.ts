import type { DatabaseSync } from 'node:sqlite';
import { createAuth } from '../lib/auth.ts';
import type { DocketEnv } from './env.ts';

export interface TestUserSessionOptions {
  email: string;
  name?: string;
  handle?: string;
  emailVerified?: boolean;
  role?: 'user' | 'mod' | 'admin';
  banned?: boolean;
  providerId?: string;
  providerAccountId?: string;
  sessionCreatedAtMs?: number;
}

export interface TestUserSessionResult {
  userId: string;
  sessionId: string;
  sessionToken: string;
  cookie: string;
  accountRowId: string | null;
}

export async function signBetterAuthSessionCookie(
  cookieName: string,
  sessionToken: string,
  secret: string,
) {
  const key = await globalThis.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );

  const sig = new Uint8Array(
    await globalThis.crypto.subtle.sign('HMAC', key, new TextEncoder().encode(sessionToken)),
  );

  const b64 = globalThis.btoa(String.fromCharCode(...sig));

  return `${cookieName}=${encodeURIComponent(`${sessionToken}.${b64}`)}`;
}

export async function createTestUserSession(
  env: DocketEnv,
  options: TestUserSessionOptions,
  sqlite?: DatabaseSync,
) {
  const requiresSqlite =
    options.emailVerified === false ||
    options.role !== undefined ||
    options.banned !== undefined ||
    options.sessionCreatedAtMs !== undefined;

  if (requiresSqlite && !sqlite) {
    throw new Error(
      'createTestUserSession requires sqlite when setting emailVerified=false, role, banned, or sessionCreatedAtMs.',
    );
  }

  const seedEnv: DocketEnv = {
    ...env,
    ENABLE_SIGNUPS: 'true',
  };

  const auth = createAuth(seedEnv, undefined, { includeOidc: false });

  const ctx = await auth.$context;

  const user = await ctx.internalAdapter.createUser(
    {
      email: options.email.toLowerCase(),
      name: options.name ?? 'Test User',
      ...(options.handle !== undefined ? { handle: options.handle } : {}),
      emailVerified: true,
    },
    { method: 'oauth' },
  );

  let accountRowId: string | null = null;

  if (options.providerId !== undefined) {
    const account = await ctx.internalAdapter.createAccount({
      userId: user.id,
      providerId: options.providerId,
      accountId:
        options.providerAccountId ?? `${options.providerId}-${crypto.randomUUID().slice(0, 8)}`,
    });

    accountRowId = account.id;
  }

  const session = await ctx.internalAdapter.createSession(user.id);

  if (sqlite) {
    if (options.emailVerified === false) {
      sqlite.prepare('UPDATE user SET email_verified = 0 WHERE id = ?').run(user.id);
    }

    if (options.role !== undefined) {
      sqlite.prepare('UPDATE user SET role = ? WHERE id = ?').run(options.role, user.id);
    }

    if (options.banned !== undefined) {
      sqlite
        .prepare('UPDATE user SET banned = ? WHERE id = ?')
        .run(options.banned ? 1 : 0, user.id);
    }

    if (options.sessionCreatedAtMs !== undefined) {
      sqlite
        .prepare('UPDATE session SET created_at = ? WHERE id = ?')
        .run(options.sessionCreatedAtMs, session.id);
    }
  }

  const cookie = await signBetterAuthSessionCookie(
    ctx.authCookies.sessionToken.name,
    session.token,
    env.BETTER_AUTH_SECRET,
  );

  return {
    userId: user.id,
    sessionId: session.id,
    sessionToken: session.token,
    cookie,
    accountRowId,
  } satisfies TestUserSessionResult;
}

export async function withFakeOAuthFetch<T>(
  responder: (url: string, init?: RequestInit) => Response | Promise<Response> | null,
  run: () => Promise<T>,
) {
  const originalFetch = globalThis.fetch;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    const mocked = await responder(url, init);

    if (mocked !== null) {
      return mocked;
    }

    return originalFetch(input, init);
  }) as typeof fetch;

  try {
    return await run();
  } finally {
    globalThis.fetch = originalFetch;
  }
}
