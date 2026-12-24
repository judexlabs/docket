import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';
import {
  getPublicSocialProviders,
  type PublicSocialProvider,
  sanitizeOidcAccountUrl,
} from '../lib/social-providers.ts';

export interface DocketEnv {
  DB: D1Database;
  EXHIBITS_BUCKET?: R2Bucket;
  BROWSER?: Fetcher;
  EXHIBIT_WORKFLOW?: unknown;
  PANEL_WORKFLOW?: unknown;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL?: string;
  ENABLE_SIGNUPS?: string;
  ENABLE_BROWSER_RUN?: string;
  ENABLE_AI_EVALUATIONS?: string;
  MAINTENANCE_READ_ONLY?: string;
  MAX_DAILY_BROWSER_RUNS?: string;
  MAX_DAILY_WORKFLOW_RUNS?: string;
  MAX_DAILY_AI_EVALS?: string;
  MAX_DAILY_AI_COPILOT?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  HUGGINGFACE_CLIENT_ID?: string;
  HUGGINGFACE_CLIENT_SECRET?: string;
  OIDC_ISSUER_URL?: string;
  OIDC_CLIENT_ID?: string;
  OIDC_CLIENT_SECRET?: string;
  OIDC_PROVIDER_NAME?: string;
  OIDC_ACCOUNT_URL?: string;
  DOCKET_BOOTSTRAP_ADMIN_EMAIL?: string;
  AI_PROVIDER?: string;
  AI_MODEL?: string;
  AI_API_KEY?: string;
  AI_BASE_URL?: string;
  AI_MODEL_FAST?: string;
  AI_MODEL_PANEL?: string;
  AI_FAST_PROVIDER?: string;
  AI_FAST_API_KEY?: string;
  AI_FAST_BASE_URL?: string;
  AI_PANEL_PROVIDER?: string;
  AI_PANEL_API_KEY?: string;
  AI_PANEL_BASE_URL?: string;
}

export interface PublicAuthConfig {
  signupsEnabled: boolean;
  socialProviders: PublicSocialProvider[];
  oidc: {
    enabled: true;
    providerId: 'oidc';
    name: string;
    accountUrl: string | null;
  } | null;
}

function nonEmpty(value: string | undefined) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

export function isFlagEnabled(value: string | undefined, defaultValue = false) {
  const normalized = nonEmpty(value)?.toLowerCase();

  if (normalized === undefined) {
    return defaultValue;
  }

  if (normalized === 'true' || normalized === '1' || normalized === 'yes') {
    return true;
  }

  if (normalized === 'false' || normalized === '0' || normalized === 'no') {
    return false;
  }

  return defaultValue;
}

export function parsePositiveInt(value: string | undefined, fallback: number) {
  const raw = nonEmpty(value);

  if (raw === null || !/^\d+$/.test(raw)) {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);

  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function getPublicAuthConfig(env: DocketEnv) {
  const hasOidc =
    nonEmpty(env.OIDC_ISSUER_URL) !== null &&
    nonEmpty(env.OIDC_CLIENT_ID) !== null &&
    nonEmpty(env.OIDC_CLIENT_SECRET) !== null;

  return {
    signupsEnabled: isFlagEnabled(env.ENABLE_SIGNUPS, true),
    socialProviders: getPublicSocialProviders(env),
    oidc: hasOidc
      ? {
          enabled: true,
          providerId: 'oidc',
          name: nonEmpty(env.OIDC_PROVIDER_NAME) ?? 'SSO',
          accountUrl: sanitizeOidcAccountUrl(env.OIDC_ACCOUNT_URL),
        }
      : null,
  } satisfies PublicAuthConfig;
}

export function getSafeRedirectPath(raw: string | null | undefined, fallback = '/') {
  if (typeof raw !== 'string' || raw.length === 0) {
    return fallback;
  }

  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) {
    return fallback;
  }

  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);

    if (code <= 0x1f || code === 0x7f) {
      return fallback;
    }
  }

  return raw;
}
