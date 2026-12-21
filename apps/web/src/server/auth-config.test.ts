// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ExecutionContext } from '@cloudflare/workers-types';
import { describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../lib/auth.ts';
import { clearOidcDiscoveryCache, fetchOidcDiscovery } from '../lib/oidc-discovery.ts';
import { resolveAuthActor } from './auth-context.ts';
import { type DocketEnv, getPublicAuthConfig, getSafeRedirectPath } from './env.ts';
import { getExecutionContext, runWithExecutionContext } from './execution-context.ts';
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
  it('omits GitHub OAuth, Turnstile, genericOAuth, and secondaryStorage when env vars are absent', () => {
    const { d1 } = createTestD1();

    const auth = createAuth(createBaseEnv(d1));

    const pluginIds = (auth.options.plugins ?? []).map((plugin) => plugin.id);

    expect(auth.options.socialProviders?.github).toBeUndefined();
    expect(pluginIds).not.toContain('captcha');
    expect(pluginIds).not.toContain('generic-oauth');
    expect(pluginIds).toContain('api-key');
    expect('secondaryStorage' in auth.options).toBe(false);
    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual(['cf-connecting-ip']);
  });

  it('requires BETTER_AUTH_SECRET and fails closed when missing', () => {
    const { d1 } = createTestD1();

    expect(() => createAuth(createBaseEnv(d1, { BETTER_AUTH_SECRET: '' }))).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });

  it('enables GitHub OAuth, Turnstile, and genericOAuth only when complete env sets are present', () => {
    const { d1 } = createTestD1();

    const partial = createAuth(
      createBaseEnv(d1, {
        GITHUB_CLIENT_ID: 'gh-id-only',
        TURNSTILE_SECRET_KEY: 'ts-secret-only',
        OIDC_ISSUER_URL: 'https://sso.example.org',
        OIDC_CLIENT_ID: 'oidc-id-only',
      }),
    );

    const partialPluginIds = (partial.options.plugins ?? []).map((p) => p.id);

    expect(partial.options.socialProviders?.github).toBeUndefined();
    expect(partialPluginIds).not.toContain('captcha');
    expect(partialPluginIds).not.toContain('generic-oauth');

    const fullEnv = createBaseEnv(d1, {
      GITHUB_CLIENT_ID: 'gh-client-id',
      GITHUB_CLIENT_SECRET: 'gh-client-secret',
      TURNSTILE_SITE_KEY: 'ts-site-key',
      TURNSTILE_SECRET_KEY: 'ts-secret-key',
      OIDC_ISSUER_URL: 'https://sso.example.org/',
      OIDC_CLIENT_ID: 'oidc-client-id',
      OIDC_CLIENT_SECRET: 'oidc-client-secret',
      OIDC_PROVIDER_NAME: 'Team SSO',
      AI_API_KEY: 'ai-super-secret',
    });

    const fullAuth = createAuth(fullEnv);

    const pluginIds = (fullAuth.options.plugins ?? []).map((p) => p.id);

    expect(fullAuth.options.socialProviders?.github).toMatchObject({
      clientId: 'gh-client-id',
      clientSecret: 'gh-client-secret',
    });

    expect(pluginIds).toContain('captcha');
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
      turnstileSiteKey: 'ts-site-key',
      providers: {
        email: true,
        github: true,
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Team SSO',
        },
      },
    });

    expect(serialized).not.toContain('gh-client-secret');
    expect(serialized).not.toContain('ts-secret-key');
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

  it('returns 403 when ENABLE_SIGNUPS=false and disables OAuth signups', async () => {
    const { d1 } = createTestD1();

    const auth = createAuth(
      createBaseEnv(d1, {
        ENABLE_SIGNUPS: 'false',
        TURNSTILE_SITE_KEY: 'ts-site-key',
        TURNSTILE_SECRET_KEY: 'ts-secret-key',
        GITHUB_CLIENT_ID: 'gh-id',
        GITHUB_CLIENT_SECRET: 'gh-secret',
        OIDC_ISSUER_URL: 'https://sso.example.org/.well-known/openid-configuration',
        OIDC_CLIENT_ID: 'oidc-id',
        OIDC_CLIENT_SECRET: 'oidc-secret',
      }),
      undefined,
      { includeOidc: true },
    );

    clearOidcDiscoveryCache();

    expect(auth.options.emailAndPassword?.disableSignUp).toBe(true);
    expect(auth.options.socialProviders?.github?.disableSignUp).toBe(true);

    const genericPlugin = (auth.options.plugins ?? []).find((p) => p.id === 'generic-oauth') as
      | { options?: { config?: Array<Record<string, unknown>> } }
      | undefined;

    expect(genericPlugin?.options?.config?.[0]?.discoveryUrl).toBe(
      'https://sso.example.org/.well-known/openid-configuration',
    );

    expect(genericPlugin?.options?.config?.[0]?.disableSignUp).toBe(true);

    const res = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'blocked@example.org',
          password: 'strong-password-12345',
          name: 'Blocked User',
        }),
      }),
    );

    expect(res.status).toBe(403);
  });

  it('skips OIDC discovery on resolveAuthActor and caches/bounds real discovery fetches', async () => {
    const { d1 } = createTestD1();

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

      const auth = createAuth(env, undefined, { includeOidc: false });

      const signUpRes = await auth.handler(
        new Request('http://localhost:3000/api/auth/sign-up/email', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            email: 'nodiscovery@example.org',
            password: 'strong-password-12345',
            name: 'No Discovery',
          }),
        }),
      );

      expect(signUpRes.status).toBe(200);

      const cookie = (signUpRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

      const signUpBody = (await signUpRes.json()) as { user: { id: string } };

      const apiKey = await auth.api.createApiKey({
        body: { name: 'no-discovery-key', userId: signUpBody.user.id },
      });

      const anonActor = await resolveAuthActor(new Request('http://localhost:3000/api/rpc'), env);

      const cookieActor = await resolveAuthActor(
        new Request('http://localhost:3000/api/rpc', { headers: { cookie } }),
        env,
      );

      const keyActor = await resolveAuthActor(
        new Request('http://localhost:3000/api/mcp', {
          headers: { 'x-api-key': apiKey.key },
        }),
        env,
      );

      expect(anonActor).toBeNull();
      expect(cookieActor?.via).toBe('session');
      expect(keyActor?.via).toBe('api_key');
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

  it('prevents self-assigned roles/reputation, bootstraps admin email, and blocks banned users', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1, { DOCKET_BOOTSTRAP_ADMIN_EMAIL: 'Admin@Example.org' });

    const auth = createAuth(env);

    const fields = auth.options.user?.additionalFields;

    expect(fields?.role?.input).toBe(false);
    expect(fields?.banned?.input).toBe(false);
    expect(fields?.reputationScore?.input).toBe(false);

    const normalRes = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'member@example.org',
          password: 'strong-password-12345',
          name: 'Normal Member',
          role: 'admin',
          banned: false,
          reputationScore: 9999,
        }),
      }),
    );

    expect(normalRes.status).toBe(200);

    const normalRow = sqlite
      .prepare('SELECT id, handle, role, banned, reputation_score FROM user WHERE email = ?')
      .get('member@example.org') as {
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

    const unverifiedAdminAttempt = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@example.org',
          password: 'strong-password-12345',
          name: 'Unverified Admin Attempt',
          emailVerified: true,
        }),
      }),
    );

    expect(unverifiedAdminAttempt.status).toBe(200);

    const unverifiedAdminRow = sqlite
      .prepare('SELECT role, email_verified FROM user WHERE email = ?')
      .get('admin@example.org') as { role: string; email_verified: number };

    expect(unverifiedAdminRow.email_verified).toBe(0);
    expect(unverifiedAdminRow.role).toBe('user');

    sqlite.prepare('DELETE FROM user WHERE email = ?').run('admin@example.org');

    const ctx = await auth.$context;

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

    const memberCookie = (normalRes.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

    const memberKey = await auth.api.createApiKey({
      body: {
        name: 'scoped-key',
        userId: normalRow.id,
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
          cookie: memberCookie,
          'x-api-key': 'dk_invalid_key',
        },
      }),
      env,
    );

    expect(badKeyWithCookie).toBeNull();

    const nonApiKeyBearer = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', {
        headers: {
          cookie: memberCookie,
          authorization: 'Bearer not_a_docket_key',
        },
      }),
      env,
    );

    expect(nonApiKeyBearer?.via).toBe('session');

    sqlite.prepare('UPDATE user SET banned = 1 WHERE id = ?').run(normalRow.id);

    const bannedCookieActor = await resolveAuthActor(
      new Request('http://localhost:3000/api/rpc', { headers: { cookie: memberCookie } }),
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

    const bannedSignIn = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'member@example.org',
          password: 'strong-password-12345',
        }),
      }),
    );

    expect(bannedSignIn.status).toBe(403);

    const bannedKeyCreate = await auth.handler(
      new Request('http://localhost:3000/api/auth/api-key/create', {
        method: 'POST',
        headers: {
          cookie: memberCookie,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'should-fail' }),
      }),
    );

    const bannedKeyList = await auth.handler(
      new Request('http://localhost:3000/api/auth/api-key/list', {
        method: 'GET',
        headers: { cookie: memberCookie },
      }),
    );

    expect(bannedKeyCreate.status).toBe(403);
    expect(bannedKeyList.status).toBe(403);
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
