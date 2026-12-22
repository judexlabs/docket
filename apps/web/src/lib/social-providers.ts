import type { DocketEnv } from '../server/env.ts';

export type SocialProviderId = 'github' | 'google' | 'discord' | 'huggingface';

export interface PublicSocialProvider {
  id: SocialProviderId;
  label: string;
  tier: 'primary' | 'secondary';
}

type SocialCredentialKey =
  | 'GITHUB_CLIENT_ID'
  | 'GITHUB_CLIENT_SECRET'
  | 'GOOGLE_CLIENT_ID'
  | 'GOOGLE_CLIENT_SECRET'
  | 'DISCORD_CLIENT_ID'
  | 'DISCORD_CLIENT_SECRET'
  | 'HUGGINGFACE_CLIENT_ID'
  | 'HUGGINGFACE_CLIENT_SECRET';

interface SocialProviderSpec {
  meta: PublicSocialProvider;
  clientIdKey: SocialCredentialKey;
  clientSecretKey: SocialCredentialKey;
}

const SOCIAL_PROVIDER_SPECS: ReadonlyArray<SocialProviderSpec> = [
  {
    meta: { id: 'github', label: 'GitHub', tier: 'primary' },
    clientIdKey: 'GITHUB_CLIENT_ID',
    clientSecretKey: 'GITHUB_CLIENT_SECRET',
  },
  {
    meta: { id: 'google', label: 'Google', tier: 'primary' },
    clientIdKey: 'GOOGLE_CLIENT_ID',
    clientSecretKey: 'GOOGLE_CLIENT_SECRET',
  },
  {
    meta: { id: 'discord', label: 'Discord', tier: 'secondary' },
    clientIdKey: 'DISCORD_CLIENT_ID',
    clientSecretKey: 'DISCORD_CLIENT_SECRET',
  },
  {
    meta: { id: 'huggingface', label: 'Hugging Face', tier: 'secondary' },
    clientIdKey: 'HUGGINGFACE_CLIENT_ID',
    clientSecretKey: 'HUGGINGFACE_CLIENT_SECRET',
  },
];

export const SOCIAL_PROVIDER_META: ReadonlyArray<PublicSocialProvider> = Object.freeze(
  SOCIAL_PROVIDER_SPECS.map((spec) => Object.freeze({ ...spec.meta })),
);

function nonEmpty(value: string | undefined) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function resolvePair(env: DocketEnv, spec: SocialProviderSpec) {
  const clientId = nonEmpty(env[spec.clientIdKey]);
  const clientSecret = nonEmpty(env[spec.clientSecretKey]);

  if (clientId === null || clientSecret === null) {
    return null;
  }

  return { clientId, clientSecret };
}

export function resolveConfiguredSocialProviders(
  env: DocketEnv,
  options: { disableSignUp: boolean },
) {
  const configured: Partial<
    Record<SocialProviderId, { clientId: string; clientSecret: string; disableSignUp: boolean }>
  > = {};

  for (const spec of SOCIAL_PROVIDER_SPECS) {
    const pair = resolvePair(env, spec);

    if (pair !== null) {
      configured[spec.meta.id] = {
        clientId: pair.clientId,
        clientSecret: pair.clientSecret,
        disableSignUp: options.disableSignUp,
      };
    }
  }

  return configured;
}

export function getPublicSocialProviders(env: DocketEnv) {
  const enabled: PublicSocialProvider[] = [];

  for (const spec of SOCIAL_PROVIDER_SPECS) {
    if (resolvePair(env, spec) !== null) {
      enabled.push({ ...spec.meta });
    }
  }

  return enabled;
}

export function sanitizeOidcAccountUrl(raw: string | undefined) {
  const trimmed = nonEmpty(raw);

  if (trimmed === null) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);

    if (parsed.username !== '' || parsed.password !== '') {
      return null;
    }

    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return null;
    }

    return parsed.toString();
  } catch {
    return null;
  }
}
