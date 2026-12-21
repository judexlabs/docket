import { createOpenAI } from '@ai-sdk/openai';
import type { LanguageModel } from 'ai';
import { type DocketEnv, isFlagEnabled } from '../env.ts';

const DEFAULT_AI_MODEL = 'gpt-4o-mini';

export type AiProviderName = 'openai' | 'openai-compatible';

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

export function resolveAiProviderConfig(env: DocketEnv, byokApiKey?: string | null) {
  if (!isFlagEnabled(env.ENABLE_AI_EVALUATIONS, true)) {
    return {
      enabled: false,
      reason: 'DISABLED',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const normalizedByok = normalizeByokKey(byokApiKey);

  const platformKey = nonEmpty(env.AI_API_KEY);

  const apiKey = normalizedByok ?? platformKey;

  if (!apiKey) {
    return {
      enabled: false,
      reason: 'NO_API_KEY',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const apiKeySource = normalizedByok ? 'byok' : 'platform';

  const baseUrlResult = parseOptionalBaseUrl(env.AI_BASE_URL);

  if (!baseUrlResult.ok) {
    return {
      enabled: false,
      reason: 'INVALID_CONFIG',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const rawProvider = nonEmpty(env.AI_PROVIDER)?.toLowerCase();

  let provider: AiProviderName;

  if (!rawProvider) {
    provider = baseUrlResult.value ? 'openai-compatible' : 'openai';
  } else if (rawProvider === 'openai' || rawProvider === 'openai-compatible') {
    provider = rawProvider;
  } else {
    return {
      enabled: false,
      reason: 'INVALID_CONFIG',
      apiKeySource: 'none',
    } satisfies ProviderConfigResult;
  }

  const modelId = nonEmpty(env.AI_MODEL) ?? DEFAULT_AI_MODEL;

  return {
    enabled: true,
    provider,
    modelId,
    apiKey,
    baseURL: baseUrlResult.value,
    apiKeySource,
  } satisfies ProviderConfigResult;
}

export function createAiLanguageModel(env: DocketEnv, byokApiKey?: string | null) {
  const config = resolveAiProviderConfig(env, byokApiKey);

  if (!config.enabled) {
    return null;
  }

  const client = createOpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    name: config.provider,
  });

  const model = client.chat(config.modelId) as LanguageModel;

  return {
    model,
    provider: config.provider,
    modelId: config.modelId,
    apiKeySource: config.apiKeySource,
  } satisfies ResolvedAiModel;
}
