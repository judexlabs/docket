// @vitest-environment node
import type { ExecutionContext } from '@cloudflare/workers-types';
import { describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../lib/auth.ts';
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
        OIDC_ISSUER_URL: 'https://sso.example.org',
        OIDC_CLIENT_ID: 'oidc-id-only',
      }),
    );

    expect(partial.options.socialProviders?.github).toBeUndefined();
    expect((partial.options.plugins ?? []).map((p) => p.id)).not.toContain('generic-oauth');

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
        GITHUB_CLIENT_ID: 'gh-id',
        GITHUB_CLIENT_SECRET: 'gh-secret',
        OIDC_ISSUER_URL: 'https://sso.example.org/.well-known/openid-configuration',
        OIDC_CLIENT_ID: 'oidc-id',
        OIDC_CLIENT_SECRET: 'oidc-secret',
      }),
    );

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

    const adminRes = await auth.handler(
      new Request('http://localhost:3000/api/auth/sign-up/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'admin@example.org',
          password: 'strong-password-12345',
          name: 'Site Admin',
        }),
      }),
    );

    expect(adminRes.status).toBe(200);

    const adminRow = sqlite
      .prepare('SELECT role FROM user WHERE email = ?')
      .get('admin@example.org') as { role: string };

    expect(adminRow.role).toBe('admin');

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
