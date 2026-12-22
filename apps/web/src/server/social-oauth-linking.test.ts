// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import { createAuth, handleAuthApiRequest } from '../lib/auth.ts';
import type { DocketEnv } from './env.ts';
import {
  createTestUserSession,
  signBetterAuthSessionCookie,
  withFakeOAuthFetch,
} from './test-auth-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const TEST_SECRET = 'test-auth-secret-0123456789abcdef0123456789';

function createSocialEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: TEST_SECRET,
    BETTER_AUTH_URL: 'http://localhost:3000',
    ENABLE_SIGNUPS: 'true',
    GITHUB_CLIENT_ID: 'gh-client-id',
    GITHUB_CLIENT_SECRET: 'gh-client-secret',
    GOOGLE_CLIENT_ID: 'google-client-id',
    GOOGLE_CLIENT_SECRET: 'google-client-secret',
    ...overrides,
  } satisfies DocketEnv;
}

function collectCookiePairs(response: Response, existingCookie?: string) {
  const pairs: string[] = [];

  if (existingCookie) {
    pairs.push(existingCookie);
  }

  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(';')[0]?.trim();

    if (pair) {
      pairs.push(pair);
    }
  }

  return pairs.join('; ');
}

function hasSessionSetCookie(response: Response) {
  return response.headers.getSetCookie().some((header) => {
    const [pair] = header.split(';');

    return (
      pair !== undefined &&
      pair.includes('better-auth.session_token=') &&
      !pair.endsWith('session_token=')
    );
  });
}

function expectRedirectError(res: Response, expectedPathname: string, expectedError: string) {
  expect(res.status).toBe(302);

  const location = new URL(res.headers.get('location') ?? '');

  expect(location.pathname).toBe(expectedPathname);
  expect(location.searchParams.get('error')).toBe(expectedError);
}

function countRows(
  sqlite: ReturnType<typeof createTestD1>['sqlite'],
  sql: string,
  ...params: Array<string | number>
) {
  return (sqlite.prepare(sql).get(...params) as { count: number }).count;
}

async function runGithubCallback(
  env: DocketEnv,
  options: {
    startPath: '/api/auth/sign-in/social' | '/api/auth/link-social';
    callbackURL: string;
    errorCallbackURL: string;
    sessionCookie?: string;
    githubUser: { id: number; login: string; name: string; email: string | null };
    githubEmails: Array<{ email: string; primary: boolean; verified: boolean }>;
  },
) {
  const startRes = await handleAuthApiRequest(
    new Request(`http://localhost:3000${options.startPath}`, {
      method: 'POST',
      headers: {
        origin: 'http://localhost:3000',
        'content-type': 'application/json',
        ...(options.sessionCookie ? { cookie: options.sessionCookie } : {}),
      },
      body: JSON.stringify({
        provider: 'github',
        callbackURL: options.callbackURL,
        errorCallbackURL: options.errorCallbackURL,
        disableRedirect: true,
      }),
    }),
    env,
  );

  expect(startRes.status).toBe(200);

  const startBody = (await startRes.json()) as { url: string };

  const state = new URL(startBody.url).searchParams.get('state');

  expect(state).toBeTruthy();

  const cookieHeader = collectCookiePairs(startRes, options.sessionCookie);

  return withFakeOAuthFetch(
    (url) => {
      if (url === 'https://github.com/login/oauth/access_token') {
        return Response.json({
          access_token: 'fake-gh-access-token',
          token_type: 'bearer',
          scope: 'read:user,user:email',
        });
      }

      if (url === 'https://api.github.com/user') {
        return Response.json({
          ...options.githubUser,
          avatar_url: 'https://avatars.example.org/u/1',
        });
      }

      if (url === 'https://api.github.com/user/emails') {
        return Response.json(options.githubEmails);
      }

      return null;
    },
    () =>
      handleAuthApiRequest(
        new Request(
          `http://localhost:3000/api/auth/callback/github?code=fake-code&state=${encodeURIComponent(state ?? '')}`,
          {
            method: 'GET',
            headers: cookieHeader ? { cookie: cookieHeader } : {},
          },
        ),
        env,
      ),
  );
}

describe('pure social auth verified-email guards and account linking', () => {
  it('rejects missing, empty, and unverified emails in databaseHooks.user.create.before', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1, { DOCKET_BOOTSTRAP_ADMIN_EMAIL: 'Admin@Example.org' });

    const ctx = await createAuth(env).$context;

    await expect(
      ctx.internalAdapter.createUser(
        { email: '', name: 'No Email', emailVerified: true },
        { method: 'oauth' },
      ),
    ).rejects.toMatchObject({ status: 'FORBIDDEN', body: { code: 'verified_email_required' } });

    await expect(
      ctx.internalAdapter.createUser(
        { email: '   ', name: 'Whitespace Email', emailVerified: true },
        { method: 'oauth' },
      ),
    ).rejects.toMatchObject({ status: 'FORBIDDEN', body: { code: 'verified_email_required' } });

    await expect(
      ctx.internalAdapter.createUser(
        { email: 'admin@example.org', name: 'Unverified Admin', emailVerified: false },
        { method: 'oauth' },
      ),
    ).rejects.toMatchObject({ status: 'FORBIDDEN', body: { code: 'verified_email_required' } });

    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM user')).toBe(0);

    const verifiedAdmin = await ctx.internalAdapter.createUser(
      { email: 'admin@example.org', name: 'Verified Admin', emailVerified: true },
      { method: 'oauth' },
    );

    const row = sqlite.prepare('SELECT role FROM user WHERE id = ?').get(verifiedAdmin.id) as {
      role: string;
    };

    expect(row.role).toBe('admin');
  });

  it('redirects brand-new unverified OAuth callback with verified_email_required and writes zero users', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1);

    const res = await runGithubCallback(env, {
      startPath: '/api/auth/sign-in/social',
      callbackURL: 'http://localhost:3000/cases',
      errorCallbackURL: 'http://localhost:3000/sign-in',
      githubUser: { id: 3001, login: 'newbie', name: 'Newbie', email: 'newbie@example.org' },
      githubEmails: [{ email: 'newbie@example.org', primary: true, verified: false }],
    });

    expectRedirectError(res, '/sign-in', 'verified_email_required');

    expect(hasSessionSetCookie(res)).toBe(false);
    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM user')).toBe(0);
    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM account')).toBe(0);
  });

  it('redirects banned user social callback with account_suspended and creates no session', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1);

    const banned = await createTestUserSession(
      env,
      {
        email: 'banned@example.org',
        providerId: 'github',
        providerAccountId: '4004',
        banned: true,
      },
      sqlite,
    );

    const sessionsBefore = countRows(
      sqlite,
      'SELECT COUNT(*) AS count FROM session WHERE user_id = ?',
      banned.userId,
    );

    const res = await runGithubCallback(env, {
      startPath: '/api/auth/sign-in/social',
      callbackURL: 'http://localhost:3000/cases',
      errorCallbackURL: 'http://localhost:3000/sign-in',
      githubUser: { id: 4004, login: 'banneduser', name: 'Banned', email: 'banned@example.org' },
      githubEmails: [{ email: 'banned@example.org', primary: true, verified: true }],
    });

    expectRedirectError(res, '/sign-in', 'account_suspended');

    expect(hasSessionSetCookie(res)).toBe(false);

    expect(
      countRows(sqlite, 'SELECT COUNT(*) AS count FROM session WHERE user_id = ?', banned.userId),
    ).toBe(sessionsBefore);
  });

  it('auto-links verified same-email GitHub callback and refuses unverified provider or local emails', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1);

    const verifiedLocal = await createTestUserSession(
      env,
      { email: 'dev@example.org', providerId: 'google', providerAccountId: 'google-dev-1' },
      sqlite,
    );

    const unverifiedProviderRes = await runGithubCallback(env, {
      startPath: '/api/auth/sign-in/social',
      callbackURL: 'http://localhost:3000/cases',
      errorCallbackURL: 'http://localhost:3000/sign-in',
      githubUser: { id: 1001, login: 'dev', name: 'Dev', email: 'dev@example.org' },
      githubEmails: [{ email: 'dev@example.org', primary: true, verified: false }],
    });

    expectRedirectError(unverifiedProviderRes, '/sign-in', 'account_not_linked');

    expect(hasSessionSetCookie(unverifiedProviderRes)).toBe(false);
    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM user')).toBe(1);

    const verifiedAutoLinkRes = await runGithubCallback(env, {
      startPath: '/api/auth/sign-in/social',
      callbackURL: 'http://localhost:3000/cases',
      errorCallbackURL: 'http://localhost:3000/sign-in',
      githubUser: { id: 1001, login: 'dev', name: 'Dev', email: 'dev@example.org' },
      githubEmails: [{ email: 'dev@example.org', primary: true, verified: true }],
    });

    expect(verifiedAutoLinkRes.status).toBe(302);
    expect(verifiedAutoLinkRes.headers.get('location')).toBe('http://localhost:3000/cases');
    expect(hasSessionSetCookie(verifiedAutoLinkRes)).toBe(true);

    const linkedProviders = sqlite
      .prepare('SELECT provider_id FROM account WHERE user_id = ? ORDER BY provider_id ASC')
      .all(verifiedLocal.userId) as Array<{ provider_id: string }>;

    expect(linkedProviders.map((row) => row.provider_id)).toEqual(['github', 'google']);

    await createTestUserSession(
      env,
      {
        email: 'unverified-local@example.org',
        emailVerified: false,
        providerId: 'google',
        providerAccountId: 'google-unv-1',
      },
      sqlite,
    );

    const unverifiedLocalRes = await runGithubCallback(env, {
      startPath: '/api/auth/sign-in/social',
      callbackURL: 'http://localhost:3000/cases',
      errorCallbackURL: 'http://localhost:3000/sign-in',
      githubUser: { id: 1002, login: 'unv', name: 'Unv', email: 'unverified-local@example.org' },
      githubEmails: [{ email: 'unverified-local@example.org', primary: true, verified: true }],
    });

    expectRedirectError(unverifiedLocalRes, '/sign-in', 'account_not_linked');

    expect(hasSessionSetCookie(unverifiedLocalRes)).toBe(false);
    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM user')).toBe(2);

    expect(
      countRows(
        sqlite,
        "SELECT COUNT(*) AS count FROM account WHERE provider_id = 'github' AND account_id = '1002'",
      ),
    ).toBe(0);
  });

  it('supports manual link-social with different verified email and blocks unverified or claimed accounts', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1);

    const alice = await createTestUserSession(
      env,
      { email: 'alice@example.org', providerId: 'google', providerAccountId: 'google-alice' },
      sqlite,
    );

    await createTestUserSession(
      env,
      { email: 'bob@example.org', providerId: 'github', providerAccountId: '5005' },
      sqlite,
    );

    const unverifiedLink = await runGithubCallback(env, {
      startPath: '/api/auth/link-social',
      callbackURL: 'http://localhost:3000/settings/account',
      errorCallbackURL: 'http://localhost:3000/settings/account',
      sessionCookie: alice.cookie,
      githubUser: { id: 2001, login: 'alice-alt', name: 'Alice', email: 'alice-alt@example.org' },
      githubEmails: [{ email: 'alice-alt@example.org', primary: true, verified: false }],
    });

    expectRedirectError(unverifiedLink, '/settings/account', 'unable_to_link_account');

    const claimedLink = await runGithubCallback(env, {
      startPath: '/api/auth/link-social',
      callbackURL: 'http://localhost:3000/settings/account',
      errorCallbackURL: 'http://localhost:3000/settings/account',
      sessionCookie: alice.cookie,
      githubUser: { id: 5005, login: 'bob', name: 'Bob', email: 'bob@example.org' },
      githubEmails: [{ email: 'bob@example.org', primary: true, verified: true }],
    });

    expectRedirectError(
      claimedLink,
      '/settings/account',
      'account_already_linked_to_different_user',
    );

    const verifiedLink = await runGithubCallback(env, {
      startPath: '/api/auth/link-social',
      callbackURL: 'http://localhost:3000/settings/account',
      errorCallbackURL: 'http://localhost:3000/settings/account',
      sessionCookie: alice.cookie,
      githubUser: { id: 2002, login: 'alice-alt', name: 'Alice', email: 'alice-alt@example.org' },
      githubEmails: [{ email: 'alice-alt@example.org', primary: true, verified: true }],
    });

    expect(verifiedLink.status).toBe(302);
    expect(verifiedLink.headers.get('location')).toBe('http://localhost:3000/settings/account');

    const aliceAccounts = sqlite
      .prepare(
        'SELECT provider_id, account_id FROM account WHERE user_id = ? ORDER BY provider_id ASC',
      )
      .all(alice.userId) as Array<{ provider_id: string; account_id: string }>;

    expect(aliceAccounts).toEqual([
      { provider_id: 'github', account_id: '2002' },
      { provider_id: 'google', account_id: 'google-alice' },
    ]);

    expect(countRows(sqlite, 'SELECT COUNT(*) AS count FROM user')).toBe(2);
  });

  it('enforces fresh session and non-empty remaining account on unlink-account', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createSocialEnv(d1);

    const seeded = await createTestUserSession(
      env,
      { email: 'unlink@example.org', providerId: 'google', providerAccountId: 'google-unlink-1' },
      sqlite,
    );

    const ctx = await createAuth(env, undefined, { includeOidc: false }).$context;

    const githubAccount = await ctx.internalAdapter.createAccount({
      userId: seeded.userId,
      providerId: 'github',
      accountId: 'gh-unlink-1',
    });

    const staleSession = await ctx.internalAdapter.createSession(seeded.userId);

    sqlite
      .prepare('UPDATE session SET created_at = ? WHERE id = ?')
      .run(Date.now() - 25 * 60 * 60 * 1000, staleSession.id);

    const staleCookie = await signBetterAuthSessionCookie(
      ctx.authCookies.sessionToken.name,
      staleSession.token,
      env.BETTER_AUTH_SECRET,
    );

    const staleRes = await handleAuthApiRequest(
      new Request('http://localhost:3000/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          cookie: staleCookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ accountId: githubAccount.id }),
      }),
      env,
    );

    expect(staleRes.status).toBe(403);

    expect(await staleRes.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });

    const beforeRows = sqlite
      .prepare('SELECT id FROM account WHERE user_id = ?')
      .all(seeded.userId) as Array<{ id: string }>;

    expect(beforeRows).toHaveLength(2);

    const unlinkRes = await handleAuthApiRequest(
      new Request('http://localhost:3000/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          cookie: seeded.cookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ accountId: githubAccount.id }),
      }),
      env,
    );

    expect(unlinkRes.status).toBe(200);

    const remainingRows = sqlite
      .prepare('SELECT id FROM account WHERE user_id = ?')
      .all(seeded.userId) as Array<{ id: string }>;

    expect(remainingRows).toEqual([{ id: seeded.accountRowId }]);

    const lastRes = await handleAuthApiRequest(
      new Request('http://localhost:3000/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          cookie: seeded.cookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ accountId: seeded.accountRowId }),
      }),
      env,
    );

    expect(lastRes.status).toBe(400);

    expect(await lastRes.json()).toMatchObject({ code: 'FAILED_TO_UNLINK_LAST_ACCOUNT' });

    const afterLastAttempt = sqlite
      .prepare('SELECT id FROM account WHERE user_id = ?')
      .all(seeded.userId) as Array<{ id: string }>;

    expect(afterLastAttempt).toEqual([{ id: seeded.accountRowId }]);
  });
});
