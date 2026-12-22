// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ExecutionContext } from '@cloudflare/workers-types';
import { describe, expect, it } from 'vite-plus/test';
import { createAuth, handleAuthApiRequest } from '../lib/auth.ts';
import { clearOidcDiscoveryCache, fetchOidcDiscovery } from '../lib/oidc-discovery.ts';
import { resolveAuthActor } from './auth-context.ts';
import { type DocketEnv, getPublicAuthConfig, getSafeRedirectPath } from './env.ts';
import { getExecutionContext, runWithExecutionContext } from './execution-context.ts';
import { createTestUserSession, withFakeOAuthFetch } from './test-auth-helpers.ts';
import { createTestD1 } from './test-sqlite-d1.ts';

const TEST_SECRET = 'test-auth-secret-0123456789abcdef0123456789';

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: TEST_SECRET,
    BETTER_AUTH_URL: 'http://localhost:3000',
    ENABLE_SIGNUPS: 'true',
    ...overrides,
  } satisfies DocketEnv;
}

function createFakeExecutionContext() {
  const pending: Promise<unknown>[] = [];

  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;

  return { ctx, pending };
}

describe('createAuth configuration', () => {
  it('uses pure social auth with no captcha plugin, no password auth, and strict linking rules', () => {
    const { d1 } = createTestD1();

    const auth = createAuth(createBaseEnv(d1));

    const pluginIds = (auth.options.plugins ?? []).map((plugin) => plugin.id);

    expect(auth.options.emailAndPassword?.enabled).toBe(false);
    expect(auth.options.socialProviders?.github).toBeUndefined();
    expect(auth.options.socialProviders?.google).toBeUndefined();
    expect(auth.options.socialProviders?.discord).toBeUndefined();
    expect(auth.options.socialProviders?.huggingface).toBeUndefined();

    expect(auth.options.account?.accountLinking).toEqual({
      enabled: true,
      trustedProviders: [],
      allowDifferentEmails: true,
      allowUnlinkingAll: false,
    });

    expect(pluginIds).not.toContain('captcha');
    expect(pluginIds).not.toContain('generic-oauth');
    expect(pluginIds).toContain('api-key');
    expect('secondaryStorage' in auth.options).toBe(false);
    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual(['cf-connecting-ip']);

    expect(auth.options.rateLimit?.customRules?.['/sign-in/social']).toEqual({
      window: 60,
      max: 30,
    });

    expect(auth.options.rateLimit?.customRules?.['/link-social']).toEqual({
      window: 60,
      max: 20,
    });
  });

  it('requires BETTER_AUTH_SECRET and fails closed when missing', () => {
    const { d1 } = createTestD1();

    expect(() => createAuth(createBaseEnv(d1, { BETTER_AUTH_SECRET: '' }))).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it('mounts all four social providers and genericOAuth only when complete credential pairs exist', () => {
    const { d1 } = createTestD1();

    const partial = createAuth(
      createBaseEnv(d1, {
        GITHUB_CLIENT_ID: 'gh-id-only',
        GOOGLE_CLIENT_SECRET: 'google-secret-only',
        DISCORD_CLIENT_ID: 'discord-id-only',
        HUGGINGFACE_CLIENT_SECRET: 'hf-secret-only',
        OIDC_ISSUER_URL: 'https://sso.example.org',
        OIDC_CLIENT_ID: 'oidc-id-only',
      }),
    );

    const partialPluginIds = (partial.options.plugins ?? []).map((p) => p.id);

    expect(partial.options.socialProviders?.github).toBeUndefined();
    expect(partial.options.socialProviders?.google).toBeUndefined();
    expect(partial.options.socialProviders?.discord).toBeUndefined();
    expect(partial.options.socialProviders?.huggingface).toBeUndefined();
    expect(partialPluginIds).not.toContain('captcha');
    expect(partialPluginIds).not.toContain('generic-oauth');

    const fullEnv = createBaseEnv(d1, {
      GITHUB_CLIENT_ID: 'gh-client-id',
      GITHUB_CLIENT_SECRET: 'gh-client-secret',
      GOOGLE_CLIENT_ID: 'google-client-id',
      GOOGLE_CLIENT_SECRET: 'google-client-secret',
      DISCORD_CLIENT_ID: 'discord-client-id',
      DISCORD_CLIENT_SECRET: 'discord-client-secret',
      HUGGINGFACE_CLIENT_ID: 'hf-client-id',
      HUGGINGFACE_CLIENT_SECRET: 'hf-client-secret',
      OIDC_ISSUER_URL: 'https://sso.example.org/',
      OIDC_CLIENT_ID: 'oidc-client-id',
      OIDC_CLIENT_SECRET: 'oidc-client-secret',
      OIDC_PROVIDER_NAME: 'Team SSO',
      OIDC_ACCOUNT_URL: 'https://id.example.org/account',
      AI_API_KEY: 'ai-super-secret',
    });

    const fullAuth = createAuth(fullEnv);

    const pluginIds = (fullAuth.options.plugins ?? []).map((p) => p.id);

    expect(fullAuth.options.socialProviders?.github).toEqual({
      clientId: 'gh-client-id',
      clientSecret: 'gh-client-secret',
      disableSignUp: false,
    });

    expect(fullAuth.options.socialProviders?.google).toEqual({
      clientId: 'google-client-id',
      clientSecret: 'google-client-secret',
      disableSignUp: false,
    });

    expect(fullAuth.options.socialProviders?.discord).toEqual({
      clientId: 'discord-client-id',
      clientSecret: 'discord-client-secret',
      disableSignUp: false,
    });

    expect(fullAuth.options.socialProviders?.huggingface).toEqual({
      clientId: 'hf-client-id',
      clientSecret: 'hf-client-secret',
      disableSignUp: false,
    });

    expect(pluginIds).not.toContain('captcha');
    expect(pluginIds).toContain('generic-oauth');

    const genericPlugin = (fullAuth.options.plugins ?? []).find((p) => p.id === 'generic-oauth') as
      | { options?: { config?: Array<Record<string, unknown>> } }
      | undefined;

    expect(genericPlugin?.options?.config?.[0]).toMatchObject({
      providerId: 'oidc',
      name: 'Team SSO',
      discoveryUrl: 'https://sso.example.org/.well-known/openid-configuration',
      clientId: 'oidc-client-id',
      clientSecret: 'oidc-client-secret',
      pkce: true,
      requireIdTokenVerification: true,
    });

    const publicConfig = getPublicAuthConfig(fullEnv);

    const serialized = JSON.stringify(publicConfig);

    expect(publicConfig).toEqual({
      signupsEnabled: true,
      socialProviders: [
        { id: 'github', label: 'GitHub', tier: 'primary' },
        { id: 'google', label: 'Google', tier: 'primary' },
        { id: 'discord', label: 'Discord', tier: 'secondary' },
        { id: 'huggingface', label: 'Hugging Face', tier: 'secondary' },
      ],
      oidc: {
        enabled: true,
        providerId: 'oidc',
        name: 'Team SSO',
        accountUrl: 'https://id.example.org/account',
      },
    });

    expect(serialized).not.toContain('gh-client-secret');
    expect(serialized).not.toContain('google-client-secret');
    expect(serialized).not.toContain('discord-client-secret');
    expect(serialized).not.toContain('hf-client-secret');
    expect(serialized).not.toContain('oidc-client-secret');
    expect(serialized).not.toContain(TEST_SECRET);
    expect(serialized).not.toContain('ai-super-secret');
  });

  it('wires ctx.waitUntil into advanced.backgroundTasks.handler', async () => {
    const { d1 } = createTestD1();

    const { ctx, pending } = createFakeExecutionContext();

    const auth = createAuth(createBaseEnv(d1), ctx);

    const task = Promise.resolve('done');

    auth.options.advanced?.backgroundTasks?.handler(task);

    expect(pending).toHaveLength(1);

    expect(await pending[0]).toBe('done');
  });

  it('sets disableSignUp on all social providers and OIDC when ENABLE_SIGNUPS=false', () => {
    const { d1 } = createTestD1();

    const auth = createAuth(
      createBaseEnv(d1, {
        ENABLE_SIGNUPS: 'false',
        GITHUB_CLIENT_ID: 'gh-id',
        GITHUB_CLIENT_SECRET: 'gh-secret',
        GOOGLE_CLIENT_ID: 'google-id',
        GOOGLE_CLIENT_SECRET: 'google-secret',
        DISCORD_CLIENT_ID: 'discord-id',
        DISCORD_CLIENT_SECRET: 'discord-secret',
        HUGGINGFACE_CLIENT_ID: 'hf-id',
        HUGGINGFACE_CLIENT_SECRET: 'hf-secret',
        OIDC_ISSUER_URL: 'https://sso.example.org/.well-known/openid-configuration',
        OIDC_CLIENT_ID: 'oidc-id',
        OIDC_CLIENT_SECRET: 'oidc-secret',
      }),
      undefined,
      { includeOidc: true },
    );

    clearOidcDiscoveryCache();

    expect(auth.options.emailAndPassword?.enabled).toBe(false);
    expect(auth.options.socialProviders?.github?.disableSignUp).toBe(true);
    expect(auth.options.socialProviders?.google?.disableSignUp).toBe(true);
    expect(auth.options.socialProviders?.discord?.disableSignUp).toBe(true);
    expect(auth.options.socialProviders?.huggingface?.disableSignUp).toBe(true);

    const genericPlugin = (auth.options.plugins ?? []).find((p) => p.id === 'generic-oauth') as
      | { options?: { config?: Array<Record<string, unknown>> } }
      | undefined;

    expect(genericPlugin?.options?.config?.[0]?.discoveryUrl).toBe(
      'https://sso.example.org/.well-known/openid-configuration',
    );

    expect(genericPlugin?.options?.config?.[0]?.disableSignUp).toBe(true);
  });

  it('returns 404 on removed password auth endpoints including trailing slashes', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, { ENABLE_SIGNUPS: 'false' });

    const paths = [
      '/api/auth/sign-up/email',
      '/api/auth/sign-up/email/',
      '/api/auth/sign-in/email',
      '/api/auth/sign-in/email/',
      '/api/auth/request-password-reset',
      '/api/auth/request-password-reset/',
    ];

    for (const path of paths) {
      const res = await handleAuthApiRequest(
        new Request(`http://localhost:3000${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: 'blocked@example.org',
            password: 'strong-password-12345',
            name: 'Blocked User',
          }),
        }),
        env,
      );

      expect(res.status, path).toBe(404);

      expect(await res.json(), path).toEqual({
        code: 'NOT_FOUND',
        message: 'Not found.',
      });
    }
  });

  it('skips OIDC discovery on resolveAuthActor, list-accounts, and unlink-account', async () => {
    const { sqlite, d1 } = createTestD1();

    let discoveryHits = 0;

    let issuerOrigin = '';

    const server = createServer((req, res) => {
      if (req.url === '/.well-known/openid-configuration') {
        discoveryHits += 1;

        res.writeHead(200, { 'content-type': 'application/json' });

        res.end(
          JSON.stringify({
            issuer: issuerOrigin,
            authorization_endpoint: `${issuerOrigin}/authorize`,
            token_endpoint: `${issuerOrigin}/token`,
            userinfo_endpoint: `${issuerOrigin}/userinfo`,
            jwks_uri: `${issuerOrigin}/jwks`,
            id_token_signing_alg_values_supported: ['RS256'],
          }),
        );

        return;
      }

      res.writeHead(404).end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });

    const address = server.address() as AddressInfo;

    issuerOrigin = `http://127.0.0.1:${address.port}`;

    try {
      clearOidcDiscoveryCache();

      const env = createBaseEnv(d1, {
        OIDC_ISSUER_URL: issuerOrigin,
        OIDC_CLIENT_ID: 'oidc-client-id',
        OIDC_CLIENT_SECRET: 'oidc-client-secret',
      });

      const seeded = await createTestUserSession(
        env,
        {
          email: 'nodiscovery@example.org',
          name: 'No Discovery',
          providerId: 'github',
          providerAccountId: 'gh-nd-1',
        },
        sqlite,
      );

      const auth = createAuth(env, undefined, { includeOidc: false });

      const apiKey = await auth.api.createApiKey({
        body: { name: 'no-discovery-key', userId: seeded.userId },
      });

      const anonActor = await resolveAuthActor(new Request('http://localhost:3000/api/rpc'), env);

      const cookieActor = await resolveAuthActor(
        new Request('http://localhost:3000/api/rpc', { headers: { cookie: seeded.cookie } }),
        env,
      );

      const keyActor = await resolveAuthActor(
        new Request('http://localhost:3000/api/mcp', {
          headers: { 'x-api-key': apiKey.key },
        }),
        env,
      );

      const listRes = await handleAuthApiRequest(
        new Request('http://localhost:3000/api/auth/list-accounts', {
          method: 'GET',
          headers: { cookie: seeded.cookie },
        }),
        env,
      );

      const unlinkRes = await handleAuthApiRequest(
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

      expect(anonActor).toBeNull();
      expect(cookieActor?.via).toBe('session');
      expect(keyActor?.via).toBe('api_key');
      expect(listRes.status).toBe(200);
      expect(unlinkRes.status).toBe(400);

      expect(await unlinkRes.json()).toMatchObject({ code: 'FAILED_TO_UNLINK_LAST_ACCOUNT' });

      expect(discoveryHits).toBe(0);

      const oidcAuthFirst = createAuth(env, undefined, { includeOidc: true });

      const oidcCtxFirst = await oidcAuthFirst.$context;

      expect(oidcCtxFirst.socialProviders.some((p) => p.id === 'oidc')).toBe(true);

      const hitsAfterFirstInit = discoveryHits;

      expect(hitsAfterFirstInit).toBeGreaterThanOrEqual(1);

      const oidcAuthSecond = createAuth(env, undefined, { includeOidc: true });

      const oidcCtxSecond = await oidcAuthSecond.$context;

      expect(oidcCtxSecond.socialProviders.some((p) => p.id === 'oidc')).toBe(true);
      expect(discoveryHits).toBe(hitsAfterFirstInit);
    } finally {
      clearOidcDiscoveryCache();

      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }

    const abortedSignals: boolean[] = [];

    const badDoc = await fetchOidcDiscovery(
      'https://sso.example.org/.well-known/openid-configuration',
      {
        timeoutMs: 25,
        fetchFn: (async (_input, init) => {
          abortedSignals.push(init?.signal instanceof AbortSignal);

          return Response.json({ issuer: 'http://insecure.example.org' });
        }) as typeof fetch,
      },
    );

    expect(badDoc).toBeNull();
    expect(abortedSignals).toEqual([true]);

    const timedOut = await fetchOidcDiscovery(
      'https://sso.example.org/.well-known/openid-configuration',
      {
        timeoutMs: 20,
        fetchFn: ((_input, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })) as typeof fetch,
      },
    );

    expect(timedOut).toBeNull();
  });

  it('prevents self-assigned roles/reputation, bootstraps verified admin only, and blocks banned users', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1, { DOCKET_BOOTSTRAP_ADMIN_EMAIL: 'Admin@Example.org' });

    const auth = createAuth(env);

    const fields = auth.options.user?.additionalFields;

    expect(fields?.role?.input).toBe(false);
    expect(fields?.banned?.input).toBe(false);
    expect(fields?.reputationScore?.input).toBe(false);

    const ctx = await auth.$context;

    const normalUser = await ctx.internalAdapter.createUser(
      {
        email: 'member@example.org',
        name: 'Normal Member',
        emailVerified: true,
        role: 'admin',
        banned: true,
        reputationScore: 9999,
      } as Parameters<typeof ctx.internalAdapter.createUser>[0],
      { method: 'oauth' },
    );

    const normalRow = sqlite
      .prepare('SELECT id, handle, role, banned, reputation_score FROM user WHERE id = ?')
      .get(normalUser.id) as {
      id: string;
      handle: string;
      role: string;
      banned: number;
      reputation_score: number;
    };

    expect(normalRow.role).toBe('user');
    expect(normalRow.banned).toBe(0);
    expect(normalRow.reputation_score).toBe(0);
    expect(normalRow.handle.length).toBeGreaterThanOrEqual(3);

    const verifiedAdmin = await ctx.internalAdapter.createUser(
      {
        email: 'admin@example.org',
        name: 'Verified Admin',
        emailVerified: true,
      },
      { method: 'oauth' },
    );

    const verifiedAdminRow = sqlite
      .prepare('SELECT role FROM user WHERE id = ?')
      .get(verifiedAdmin.id) as { role: string };

    expect(verifiedAdminRow.role).toBe('admin');

    const memberSession = await createTestUserSession(
      env,
      { email: 'active@example.org', name: 'Active Member', providerId: 'github' },
      sqlite,
    );

    const memberKey = await auth.api.createApiKey({
      body: {
        name: 'scoped-key',
        userId: memberSession.userId,
        permissions: { docket: ['cases:read', 'mcp:read'] },
      },
    });

    const activeKeyActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/mcp', {
        headers: { authorization: `Bearer ${memberKey.key}` },
      }),
      env,
    );

    expect(activeKeyActor?.via).toBe('api_key');
    expect(activeKeyActor?.scopes).toEqual(['cases:read', 'mcp:read']);

    const badKeyWithCookie = await resolveAuthActor(
      new Request('http://localhost:3000/api/mcp', {
        headers: {
          cookie: memberSession.cookie,
          'x-api-key': 'dk_invalid_key',
        },
      }),
      env,
    );

    expect(badKeyWithCookie).toBeNull();

    const nonApiKeyBearer = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', {
        headers: {
          cookie: memberSession.cookie,
          authorization: 'Bearer not_a_docket_key',
        },
      }),
      env,
    );

    expect(nonApiKeyBearer?.via).toBe('session');

    sqlite.prepare('UPDATE user SET banned = 1 WHERE id = ?').run(memberSession.userId);

    const bannedCookieActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', {
        headers: { cookie: memberSession.cookie },
      }),
      env,
    );

    const bannedKeyActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/mcp', {
        headers: { 'x-api-key': memberKey.key },
      }),
      env,
    );

    expect(bannedCookieActor).toBeNull();
    expect(bannedKeyActor).toBeNull();

    const bannedKeyCreate = await auth.handler(
      new Request('http://localhost:3000/api/auth/api-key/create', {
        method: 'POST',
        headers: {
          cookie: memberSession.cookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'should-fail' }),
      }),
    );

    const bannedKeyList = await auth.handler(
      new Request('http://localhost:3000/api/auth/api-key/list', {
        method: 'GET',
        headers: { cookie: memberSession.cookie },
      }),
    );

    const bannedLinkSocial = await auth.handler(
      new Request('http://localhost:3000/api/auth/link-social', {
        method: 'POST',
        headers: {
          cookie: memberSession.cookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'github',
          callbackURL: 'http://localhost:3000/settings/account',
        }),
      }),
    );

    const bannedUnlinkAccount = await auth.handler(
      new Request('http://localhost:3000/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          cookie: memberSession.cookie,
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ accountId: memberSession.accountRowId }),
      }),
    );

    expect(bannedKeyCreate.status).toBe(403);

    expect(await bannedKeyCreate.json()).toMatchObject({ code: 'account_suspended' });

    expect(bannedKeyList.status).toBe(403);

    expect(await bannedKeyList.json()).toMatchObject({ code: 'account_suspended' });

    expect(bannedLinkSocial.status).toBe(403);

    expect(await bannedLinkSocial.json()).toMatchObject({ code: 'account_suspended' });

    expect(bannedUnlinkAccount.status).toBe(403);

    expect(await bannedUnlinkAccount.json()).toMatchObject({ code: 'account_suspended' });
  });

  it('redirects new-user OAuth callback with signup_disabled when ENABLE_SIGNUPS=false', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1, {
      ENABLE_SIGNUPS: 'false',
      GITHUB_CLIENT_ID: 'gh-client-id',
      GITHUB_CLIENT_SECRET: 'gh-client-secret',
    });

    const startRes = await handleAuthApiRequest(
      new Request('http://localhost:3000/api/auth/sign-in/social', {
        method: 'POST',
        headers: {
          origin: 'http://localhost:3000',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          provider: 'github',
          callbackURL: 'http://localhost:3000/cases',
          errorCallbackURL: 'http://localhost:3000/sign-in',
          disableRedirect: true,
        }),
      }),
      env,
    );

    expect(startRes.status).toBe(200);

    const startBody = (await startRes.json()) as { url: string };

    const state = new URL(startBody.url).searchParams.get('state');

    expect(state).toBeTruthy();

    const stateCookie = startRes.headers
      .getSetCookie()
      .map((header) => header.split(';')[0]?.trim())
      .filter((pair): pair is string => Boolean(pair))
      .join('; ');

    const callbackRes = await withFakeOAuthFetch(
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
            id: 9009,
            login: 'newsignup',
            name: 'New Signup',
            email: 'paused@example.org',
            avatar_url: 'https://avatars.example.org/u/9009',
          });
        }

        if (url === 'https://api.github.com/user/emails') {
          return Response.json([{ email: 'paused@example.org', primary: true, verified: true }]);
        }

        return null;
      },
      () =>
        handleAuthApiRequest(
          new Request(
            `http://localhost:3000/api/auth/callback/github?code=fake-code&state=${encodeURIComponent(state ?? '')}`,
            {
              method: 'GET',
              headers: stateCookie ? { cookie: stateCookie } : {},
            },
          ),
          env,
        ),
    );

    expect(callbackRes.status).toBe(302);

    const location = new URL(callbackRes.headers.get('location') ?? '');

    expect(location.pathname).toBe('/sign-in');
    expect(location.searchParams.get('error')).toBe('signup_disabled');

    const hasSessionCookie = callbackRes.headers.getSetCookie().some((header) => {
      const [pair] = header.split(';');

      return (
        pair !== undefined && pair.includes('session_token=') && !pair.endsWith('session_token=')
      );
    });

    expect(hasSessionCookie).toBe(false);

    const createdCount = (
      sqlite
        .prepare('SELECT COUNT(*) AS count FROM user WHERE email = ?')
        .get('paused@example.org') as {
        count: number;
      }
    ).count;

    expect(createdCount).toBe(0);
  });
});

describe('auth helpers', () => {
  it('validates safe relative redirect paths and rejects open redirects and control chars', () => {
    expect(getSafeRedirectPath('/cases/demo?sort=hot#exhibits')).toBe(
      '/cases/demo?sort=hot#exhibits',
    );

    expect(getSafeRedirectPath('/submit')).toBe('/submit');
    expect(getSafeRedirectPath(null)).toBe('/');
    expect(getSafeRedirectPath('')).toBe('/');
    expect(getSafeRedirectPath('//evil.example.org')).toBe('/');
    expect(getSafeRedirectPath('/\\evil.example.org')).toBe('/');
    expect(getSafeRedirectPath('https://evil.example.org')).toBe('/');
    expect(getSafeRedirectPath('javascript:alert(1)')).toBe('/');
    expect(getSafeRedirectPath('/cases/\r\nSet-Cookie: x=1')).toBe('/');
    expect(getSafeRedirectPath('/cases/\u0000foo')).toBe('/');
    expect(getSafeRedirectPath('/cases/\u007ffoo')).toBe('/');
    expect(getSafeRedirectPath('bad', '/sign-in')).toBe('/sign-in');
  });

  it('isolates ExecutionContext per async request scope', async () => {
    const a = createFakeExecutionContext();

    const b = createFakeExecutionContext();

    const [seenA, seenB] = await Promise.all([
      runWithExecutionContext(a.ctx, async () => {
        await Promise.resolve();

        return getExecutionContext();
      }),
      runWithExecutionContext(b.ctx, async () => {
        await Promise.resolve();

        return getExecutionContext();
      }),
    ]);

    expect(seenA).toBe(a.ctx);
    expect(seenB).toBe(b.ctx);
    expect(getExecutionContext()).toBeUndefined();
  });
});
