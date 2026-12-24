import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { type DocketEnv, isFlagEnabled } from '../env.ts';
import type { AiTier, ByokOptions, ByokProvider } from './rubrics.ts';

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

const SAFE_BYOK_MODEL_RE = /^[a-zA-Z0-9._:/-]{2,100}$/;

const PLATFORM_PROVIDERS = new Set<PlatformProviderName>([
  'openai',
  'anthropic',
  'google',
  'openai-compatible',
]);

const BYOK_PROVIDERS = new Set<ByokProvider>(['openai', 'anthropic', 'google', 'openrouter']);

type PlatformProviderName = 'openai' | 'anthropic' | 'google' | 'openai-compatible';

export type AiProviderName = PlatformProviderName | 'openrouter';

export interface ResolvedAiModel {
  model: LanguageModel;
  provider: AiProviderName;
  modelId: string;
  apiKeySource: 'platform' | 'byok';
}

interface ProviderConfigDisabled {
  enabled: false;
  reason: 'DISABLED' | 'NO_API_KEY' | 'INVALID_CONFIG';
  apiKeySource: 'none';
}

interface ProviderConfigEnabled {
  enabled: true;
  provider: AiProviderName;
  modelId: string;
  apiKey: string;
  baseURL?: string;
  apiKeySource: 'platform' | 'byok';
}

type ProviderConfigResult = ProviderConfigDisabled | ProviderConfigEnabled;

function nonEmpty(value: string | null | undefined) {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

function getDefaultModel(provider: AiProviderName, tier?: AiTier) {
  switch (provider) {
    case 'anthropic':
      return tier === 'panel' ? 'claude-sonnet-5-5' : 'claude-haiku-5-5';
    case 'google':
      return tier === 'panel' ? 'gemini-3.8-flash' : 'gemini-3.5-flash-lite';
    case 'openrouter':
      return 'openai/gpt-4o-mini';
    case 'openai':
    case 'openai-compatible':
      return 'gpt-4o-mini';
  }
}

export function normalizeByokKey(raw: string | null | undefined) {
  const cleaned = nonEmpty(raw);

  if (!cleaned) {
    return null;
  }

  if (cleaned.length > 512 || /[\r\n]/.test(cleaned)) {
    return null;
  }

  return cleaned;
}

export function redactSecret(
  text: string,
  secret?: string | null | ReadonlyArray<string | null | undefined>,
) {
  const candidates = Array.isArray(secret) ? secret : [secret];

  let redacted = text;

  for (const candidate of candidates) {
    const key = nonEmpty(candidate);

    if (key) {
      redacted = redacted.replaceAll(key, '[REDACTED_KEY]');
    }
  }

  return redacted;
}

function parseOptionalBaseUrl(raw: string | undefined) {
  const candidate = nonEmpty(raw);

  if (!candidate) {
    return { ok: true as const, value: undefined };
  }

  try {
    const parsed = new URL(candidate);

    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false as const };
    }

    return { ok: true as const, value: parsed.toString().replace(/\/+$/, '') };
  } catch {
    return { ok: false as const };
  }
}

function invalidConfig() {
  return {
    enabled: false,
    reason: 'INVALID_CONFIG',
    apiKeySource: 'none',
  } satisfies ProviderConfigDisabled;
}

function resolveByokConfig(apiKey: string, byokOptions: ByokOptions, tier?: AiTier) {
  const rawProvider = nonEmpty(byokOptions.provider)?.toLowerCase();

  let provider: ByokProvider = 'openai';

  if (rawProvider !== undefined) {
    if (!BYOK_PROVIDERS.has(rawProvider as ByokProvider)) {
      return invalidConfig() satisfies ProviderConfigResult;
    }

    provider = rawProvider as ByokProvider;
  }

  const rawModel = nonEmpty(byokOptions.model);

  if (rawModel !== null && !SAFE_BYOK_MODEL_RE.test(rawModel)) {
    return invalidConfig() satisfies ProviderConfigResult;
  }

  const modelId = rawModel ?? getDefaultModel(provider, tier);

  return {
    enabled: true,
    provider,
    modelId,
    apiKey,
    baseURL: provider === 'openrouter' ? OPENROUTER_BASE_URL : undefined,
    apiKeySource: 'byok',
  } satisfies ProviderConfigResult;
}

export function resolveAiProviderConfig(
  env: DocketEnv,
  byok?: ByokOptions | string | null,
  tier?: AiTier,
) {
  if (!isFlagEnabled(env.ENABLE_AI_EVALUATIONS, true)) {
    return {
      enabled: false,
      reason: 'DISABLED',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const byokOptions: ByokOptions =
    typeof byok === 'string' || byok === null || byok === undefined ? { apiKey: byok } : byok;

  const normalizedByok = normalizeByokKey(byokOptions.apiKey);

  if (normalizedByok) {
    return resolveByokConfig(normalizedByok, byokOptions, tier);
  }

  const tierApiKey =
    tier === 'fast' ? env.AI_FAST_API_KEY : tier === 'panel' ? env.AI_PANEL_API_KEY : undefined;

  const tierProvider =
    tier === 'fast' ? env.AI_FAST_PROVIDER : tier === 'panel' ? env.AI_PANEL_PROVIDER : undefined;

  const tierBaseUrl =
    tier === 'fast' ? env.AI_FAST_BASE_URL : tier === 'panel' ? env.AI_PANEL_BASE_URL : undefined;

  const tierModel =
    tier === 'fast' ? env.AI_MODEL_FAST : tier === 'panel' ? env.AI_MODEL_PANEL : undefined;

  const baseRawProvider = nonEmpty(env.AI_PROVIDER)?.toLowerCase() ?? null;

  const normalizedTierProvider = nonEmpty(tierProvider)?.toLowerCase() ?? null;

  const implicitBaseProvider =
    baseRawProvider ?? (nonEmpty(env.AI_BASE_URL) ? 'openai-compatible' : 'openai');

  const tierOverridesProvider =
    normalizedTierProvider !== null && normalizedTierProvider !== implicitBaseProvider;

  const explicitTierBaseUrl = nonEmpty(tierBaseUrl);

  const apiKey =
    nonEmpty(tierApiKey) ??
    (!tierOverridesProvider || explicitTierBaseUrl !== null ? nonEmpty(env.AI_API_KEY) : null);

  if (!apiKey) {
    return {
      enabled: false,
      reason: 'NO_API_KEY',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const rawBaseUrl = explicitTierBaseUrl ?? (tierOverridesProvider ? undefined : env.AI_BASE_URL);

  const baseUrlResult = parseOptionalBaseUrl(rawBaseUrl);

  if (!baseUrlResult.ok) {
    return invalidConfig() satisfies ProviderConfigResult;
  }

  const rawProvider = normalizedTierProvider ?? baseRawProvider;

  let provider: PlatformProviderName;

  if (!rawProvider) {
    provider = baseUrlResult.value ? 'openai-compatible' : 'openai';
  } else if (PLATFORM_PROVIDERS.has(rawProvider as PlatformProviderName)) {
    provider = rawProvider as PlatformProviderName;
  } else {
    return invalidConfig() satisfies ProviderConfigResult;
  }

  const modelId =
    nonEmpty(tierModel) ??
    (tierOverridesProvider ? null : nonEmpty(env.AI_MODEL)) ??
    getDefaultModel(provider, tier);

  return {
    enabled: true,
    provider,
    modelId,
    apiKey,
    baseURL: baseUrlResult.value,
    apiKeySource: 'platform',
  } satisfies ProviderConfigResult;
}

function buildLanguageModel(config: ProviderConfigEnabled) {
  switch (config.provider) {
    case 'anthropic':
      return createAnthropic({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        name: config.provider,
      }).chat(config.modelId) as LanguageModel;
    case 'google':
      return createGoogle({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        name: config.provider,
      }).chat(config.modelId) as LanguageModel;
    case 'openai':
    case 'openai-compatible':
    case 'openrouter':
      return createOpenAI({
        apiKey: config.apiKey,
        baseURL: config.baseURL,
        name: config.provider,
      }).chat(config.modelId) as LanguageModel;
  }
}

export function createAiLanguageModel(
  env: DocketEnv,
  byok?: ByokOptions | string | null,
  tier?: AiTier,
) {
  const config = resolveAiProviderConfig(env, byok, tier);

  if (!config.enabled) {
    return null;
  }

  return {
    model: buildLanguageModel(config),
    provider: config.provider,
    modelId: config.modelId,
    apiKeySource: config.apiKeySource,
  } satisfies ResolvedAiModel;
}
