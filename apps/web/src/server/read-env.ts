import type { D1Database, Fetcher, R2Bucket } from '@cloudflare/workers-types';
import type { DocketEnv } from './env.ts';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isD1Database(value: unknown): value is D1Database {
  return (
    isRecord(value) && typeof value.prepare === 'function' && typeof value.batch === 'function'
  );
}

function isR2Bucket(value: unknown): value is R2Bucket {
  return isRecord(value) && typeof value.get === 'function' && typeof value.put === 'function';
}

function isFetcher(value: unknown): value is Fetcher {
  return isRecord(value) && typeof value.fetch === 'function';
}

function readOptionalString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];

  return typeof value === 'string' ? value : undefined;
}

export function readDocketEnv(raw: unknown): DocketEnv {
  if (!isRecord(raw) || !isD1Database(raw.DB)) {
    throw new Error('Missing or invalid D1 database binding (DB).');
  }

  return {
    DB: raw.DB,
    EXHIBITS_BUCKET: isR2Bucket(raw.EXHIBITS_BUCKET) ? raw.EXHIBITS_BUCKET : undefined,
    BROWSER: isFetcher(raw.BROWSER) ? raw.BROWSER : undefined,
    EXHIBIT_WORKFLOW: raw.EXHIBIT_WORKFLOW,
    PANEL_WORKFLOW: raw.PANEL_WORKFLOW,
    BETTER_AUTH_SECRET: readOptionalString(raw, 'BETTER_AUTH_SECRET') ?? '',
    BETTER_AUTH_URL: readOptionalString(raw, 'BETTER_AUTH_URL'),
    ENABLE_SIGNUPS: readOptionalString(raw, 'ENABLE_SIGNUPS'),
    ENABLE_BROWSER_RUN: readOptionalString(raw, 'ENABLE_BROWSER_RUN'),
    ENABLE_AI_EVALUATIONS: readOptionalString(raw, 'ENABLE_AI_EVALUATIONS'),
    MAINTENANCE_READ_ONLY: readOptionalString(raw, 'MAINTENANCE_READ_ONLY'),
    MAX_DAILY_BROWSER_RUNS: readOptionalString(raw, 'MAX_DAILY_BROWSER_RUNS'),
    MAX_DAILY_WORKFLOW_RUNS: readOptionalString(raw, 'MAX_DAILY_WORKFLOW_RUNS'),
    MAX_DAILY_AI_EVALS: readOptionalString(raw, 'MAX_DAILY_AI_EVALS'),
    MAX_DAILY_AI_COPILOT: readOptionalString(raw, 'MAX_DAILY_AI_COPILOT'),
    GITHUB_CLIENT_ID: readOptionalString(raw, 'GITHUB_CLIENT_ID'),
    GITHUB_CLIENT_SECRET: readOptionalString(raw, 'GITHUB_CLIENT_SECRET'),
    GOOGLE_CLIENT_ID: readOptionalString(raw, 'GOOGLE_CLIENT_ID'),
    GOOGLE_CLIENT_SECRET: readOptionalString(raw, 'GOOGLE_CLIENT_SECRET'),
    DISCORD_CLIENT_ID: readOptionalString(raw, 'DISCORD_CLIENT_ID'),
    DISCORD_CLIENT_SECRET: readOptionalString(raw, 'DISCORD_CLIENT_SECRET'),
    HUGGINGFACE_CLIENT_ID: readOptionalString(raw, 'HUGGINGFACE_CLIENT_ID'),
    HUGGINGFACE_CLIENT_SECRET: readOptionalString(raw, 'HUGGINGFACE_CLIENT_SECRET'),
    OIDC_ISSUER_URL: readOptionalString(raw, 'OIDC_ISSUER_URL'),
    OIDC_CLIENT_ID: readOptionalString(raw, 'OIDC_CLIENT_ID'),
    OIDC_CLIENT_SECRET: readOptionalString(raw, 'OIDC_CLIENT_SECRET'),
    OIDC_PROVIDER_NAME: readOptionalString(raw, 'OIDC_PROVIDER_NAME'),
    OIDC_ACCOUNT_URL: readOptionalString(raw, 'OIDC_ACCOUNT_URL'),
    DOCKET_BOOTSTRAP_ADMIN_EMAIL: readOptionalString(raw, 'DOCKET_BOOTSTRAP_ADMIN_EMAIL'),
    AI_PROVIDER: readOptionalString(raw, 'AI_PROVIDER'),
    AI_MODEL: readOptionalString(raw, 'AI_MODEL'),
    AI_API_KEY: readOptionalString(raw, 'AI_API_KEY'),
    AI_BASE_URL: readOptionalString(raw, 'AI_BASE_URL'),
    AI_MODEL_FAST: readOptionalString(raw, 'AI_MODEL_FAST'),
    AI_MODEL_PANEL: readOptionalString(raw, 'AI_MODEL_PANEL'),
    AI_FAST_PROVIDER: readOptionalString(raw, 'AI_FAST_PROVIDER'),
    AI_FAST_API_KEY: readOptionalString(raw, 'AI_FAST_API_KEY'),
    AI_FAST_BASE_URL: readOptionalString(raw, 'AI_FAST_BASE_URL'),
    AI_PANEL_PROVIDER: readOptionalString(raw, 'AI_PANEL_PROVIDER'),
    AI_PANEL_API_KEY: readOptionalString(raw, 'AI_PANEL_API_KEY'),
    AI_PANEL_BASE_URL: readOptionalString(raw, 'AI_PANEL_BASE_URL'),
  };
}
