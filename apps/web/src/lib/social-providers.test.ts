// @vitest-environment node
import type { D1Database } from '@cloudflare/workers-types';
import { describe, expect, it } from 'vite-plus/test';
import { type DocketEnv, getPublicAuthConfig } from '../server/env.ts';
import {
  getPublicSocialProviders,
  resolveConfiguredSocialProviders,
  SOCIAL_PROVIDER_META,
  type SocialProviderId,
  sanitizeOidcAccountUrl,
} from './social-providers.ts';

function createBaseEnv(overrides: Partial<DocketEnv> = {}) {
  return {
    DB: {} as D1Database,
    BETTER_AUTH_SECRET: 'test-auth-secret-0123456789abcdef0123456789',
    ...overrides,
  } satisfies DocketEnv;
}

describe('SOCIAL_PROVIDER_META', () => {
  it('defines the four providers in exact order, labels, and tiers', () => {
    expect(SOCIAL_PROVIDER_META).toEqual([
      { id: 'github', label: 'GitHub', tier: 'primary' },
      { id: 'google', label: 'Google', tier: 'primary' },
      { id: 'discord', label: 'Discord', tier: 'secondary' },
      { id: 'huggingface', label: 'Hugging Face', tier: 'secondary' },
    ]);
  });
});

describe('resolveConfiguredSocialProviders & getPublicSocialProviders', () => {
  const credentialPairs: ReadonlyArray<{
    id: SocialProviderId;
    idKey: keyof DocketEnv;
    secretKey: keyof DocketEnv;
  }> = [
    { id: 'github', idKey: 'GITHUB_CLIENT_ID', secretKey: 'GITHUB_CLIENT_SECRET' },
    { id: 'google', idKey: 'GOOGLE_CLIENT_ID', secretKey: 'GOOGLE_CLIENT_SECRET' },
    { id: 'discord', idKey: 'DISCORD_CLIENT_ID', secretKey: 'DISCORD_CLIENT_SECRET' },
    {
      id: 'huggingface',
      idKey: 'HUGGINGFACE_CLIENT_ID',
      secretKey: 'HUGGINGFACE_CLIENT_SECRET',
    },
  ];

  it('omits all providers when env vars are absent', () => {
    const env = createBaseEnv();

    expect(resolveConfiguredSocialProviders(env, { disableSignUp: false })).toEqual({});
    expect(getPublicSocialProviders(env)).toEqual([]);
  });

  it.each(credentialPairs)(
    'fails closed for $id when either client ID or secret is missing or whitespace-only',
    ({ id, idKey, secretKey }) => {
      const partialCases: Array<Partial<DocketEnv>> = [
        { [idKey]: 'client-id-only' },
        { [secretKey]: 'client-secret-only' },
        { [idKey]: '   ', [secretKey]: 'valid-secret' },
        { [idKey]: 'valid-id', [secretKey]: '\t\n ' },
        { [idKey]: '', [secretKey]: 'valid-secret' },
      ];

      for (const overrides of partialCases) {
        const env = createBaseEnv(overrides);
        const resolved = resolveConfiguredSocialProviders(env, { disableSignUp: false });
        const pub = getPublicSocialProviders(env);

        expect(resolved[id]).toBeUndefined();
        expect(pub.find((provider) => provider.id === id)).toBeUndefined();
      }
    },
  );

  it('resolves complete credential pairs with trimmed values and propagates disableSignUp', () => {
    const env = createBaseEnv({
      GITHUB_CLIENT_ID: '  gh-id  ',
      GITHUB_CLIENT_SECRET: ' gh-secret\n',
      GOOGLE_CLIENT_ID: '\tgoogle-id ',
      GOOGLE_CLIENT_SECRET: ' google-secret ',
      DISCORD_CLIENT_ID: 'discord-id ',
      DISCORD_CLIENT_SECRET: ' discord-secret',
      HUGGINGFACE_CLIENT_ID: ' hf-id ',
      HUGGINGFACE_CLIENT_SECRET: ' hf-secret ',
    });

    expect(resolveConfiguredSocialProviders(env, { disableSignUp: true })).toEqual({
      github: { clientId: 'gh-id', clientSecret: 'gh-secret', disableSignUp: true },
      google: { clientId: 'google-id', clientSecret: 'google-secret', disableSignUp: true },
      discord: { clientId: 'discord-id', clientSecret: 'discord-secret', disableSignUp: true },
      huggingface: { clientId: 'hf-id', clientSecret: 'hf-secret', disableSignUp: true },
    });

    expect(resolveConfiguredSocialProviders(env, { disableSignUp: false })).toEqual({
      github: { clientId: 'gh-id', clientSecret: 'gh-secret', disableSignUp: false },
      google: { clientId: 'google-id', clientSecret: 'google-secret', disableSignUp: false },
      discord: { clientId: 'discord-id', clientSecret: 'discord-secret', disableSignUp: false },
      huggingface: { clientId: 'hf-id', clientSecret: 'hf-secret', disableSignUp: false },
    });

    expect(getPublicSocialProviders(env)).toEqual([...SOCIAL_PROVIDER_META]);
  });
});

describe('sanitizeOidcAccountUrl', () => {
  it('accepts https URLs and local loopback http URLs', () => {
    expect(sanitizeOidcAccountUrl('https://sso.example.com/account')).toBe(
      'https://sso.example.com/account',
    );

    expect(sanitizeOidcAccountUrl('  https://sso.example.com/account  ')).toBe(
      'https://sso.example.com/account',
    );

    expect(sanitizeOidcAccountUrl('http://localhost:8787/account')).toBe(
      'http://localhost:8787/account',
    );

    expect(sanitizeOidcAccountUrl('http://127.0.0.1:8787/account')).toBe(
      'http://127.0.0.1:8787/account',
    );
  });

  it('returns null for missing, invalid, or unsafe URLs', () => {
    expect(sanitizeOidcAccountUrl(undefined)).toBeNull();
    expect(sanitizeOidcAccountUrl('')).toBeNull();
    expect(sanitizeOidcAccountUrl('   ')).toBeNull();
    expect(sanitizeOidcAccountUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeOidcAccountUrl('data:text/html,hi')).toBeNull();
    expect(sanitizeOidcAccountUrl('http://sso.example.com/account')).toBeNull();
    expect(sanitizeOidcAccountUrl('not-a-url')).toBeNull();
    expect(sanitizeOidcAccountUrl('https://user:pass@sso.example.com/account')).toBeNull();
  });
});

describe('getPublicAuthConfig', () => {
  it('composes public socialProviders and oidc without leaking client IDs or secrets', () => {
    const secrets = [
      'secret-gh-id',
      'secret-gh-secret',
      'secret-google-id',
      'secret-google-secret',
      'secret-discord-id',
      'secret-discord-secret',
      'secret-hf-id',
      'secret-hf-secret',
      'secret-oidc-id',
      'secret-oidc-secret',
      'test-auth-secret-0123456789abcdef0123456789',
    ];

    const env = createBaseEnv({
      ENABLE_SIGNUPS: 'false',
      GITHUB_CLIENT_ID: 'secret-gh-id',
      GITHUB_CLIENT_SECRET: 'secret-gh-secret',
      GOOGLE_CLIENT_ID: 'secret-google-id',
      GOOGLE_CLIENT_SECRET: 'secret-google-secret',
      DISCORD_CLIENT_ID: 'secret-discord-id',
      DISCORD_CLIENT_SECRET: 'secret-discord-secret',
      HUGGINGFACE_CLIENT_ID: 'secret-hf-id',
      HUGGINGFACE_CLIENT_SECRET: 'secret-hf-secret',
      OIDC_ISSUER_URL: 'https://sso.example.com',
      OIDC_CLIENT_ID: 'secret-oidc-id',
      OIDC_CLIENT_SECRET: 'secret-oidc-secret',
      OIDC_PROVIDER_NAME: '  Example SSO  ',
      OIDC_ACCOUNT_URL: 'https://sso.example.com/account',
    });

    const config = getPublicAuthConfig(env);

    expect(config).toEqual({
      signupsEnabled: false,
      socialProviders: [...SOCIAL_PROVIDER_META],
      oidc: {
        enabled: true,
        providerId: 'oidc',
        name: 'Example SSO',
        accountUrl: 'https://sso.example.com/account',
      },
    });

    const serialized = JSON.stringify(config);

    for (const secret of secrets) {
      expect(serialized).not.toContain(secret);
    }
  });

  it('sanitizes unsafe OIDC_ACCOUNT_URL to null and omits oidc when incomplete', () => {
    const withUnsafeUrl = createBaseEnv({
      OIDC_ISSUER_URL: 'https://sso.example.com',
      OIDC_CLIENT_ID: 'oidc-id',
      OIDC_CLIENT_SECRET: 'oidc-secret',
      OIDC_ACCOUNT_URL: 'javascript:alert(1)',
    });

    expect(getPublicAuthConfig(withUnsafeUrl)).toEqual({
      signupsEnabled: true,
      socialProviders: [],
      oidc: {
        enabled: true,
        providerId: 'oidc',
        name: 'SSO',
        accountUrl: null,
      },
    });

    const withIncompleteOidc = createBaseEnv({
      OIDC_ISSUER_URL: 'https://sso.example.com',
      OIDC_CLIENT_ID: 'oidc-id',
    });

    expect(getPublicAuthConfig(withIncompleteOidc)).toEqual({
      signupsEnabled: true,
      socialProviders: [],
      oidc: null,
    });
  });
});
