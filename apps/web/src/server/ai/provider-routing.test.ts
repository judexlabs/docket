// @vitest-environment node
import { describe, expect, it } from 'vite-plus/test';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { resolveAiProviderConfig } from './provider.ts';

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-ai-routing-secret-0123456789abcdef012345',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    ...overrides,
  } satisfies DocketEnv;
}

describe('cross-provider tier override isolation', () => {
  it('returns NO_API_KEY instead of leaking AI_API_KEY when a tier overrides AI_PROVIDER without its own key or baseURL', () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_API_KEY: 'sk-openai-do-not-leak',
      AI_MODEL: 'gpt-4o-mini',
      AI_PANEL_PROVIDER: 'anthropic',
    });

    expect(resolveAiProviderConfig(env, null, 'panel')).toEqual({
      enabled: false,
      reason: 'NO_API_KEY',
      apiKeySource: 'none',
    });

    const implicitBaseEnv = createBaseEnv(d1, {
      AI_BASE_URL: 'https://gateway.example.com/v1',
      AI_API_KEY: 'sk-gateway-do-not-leak',
      AI_PANEL_PROVIDER: 'google',
    });

    expect(resolveAiProviderConfig(implicitBaseEnv, null, 'panel')).toEqual({
      enabled: false,
      reason: 'NO_API_KEY',
      apiKeySource: 'none',
    });
  });

  it('uses the overridden provider default model instead of inheriting AI_MODEL', () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'sk-openai-base',
      AI_FAST_PROVIDER: 'anthropic',
      AI_FAST_API_KEY: 'sk-ant-fast',
    });

    expect(resolveAiProviderConfig(env, null, 'fast')).toEqual({
      enabled: true,
      provider: 'anthropic',
      modelId: 'claude-haiku-5-5',
      apiKey: 'sk-ant-fast',
      baseURL: undefined,
      apiKeySource: 'platform',
    });
  });

  it('permits AI_API_KEY fallback when tierOverridesProvider specifies an explicit tier baseURL while still blocking AI_MODEL inheritance', () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'sk-shared-gateway-token',
      AI_PANEL_PROVIDER: 'anthropic',
      AI_PANEL_BASE_URL: 'https://gateway.example.com/anthropic',
    });

    expect(resolveAiProviderConfig(env, null, 'panel')).toEqual({
      enabled: true,
      provider: 'anthropic',
      modelId: 'claude-sonnet-5-5',
      apiKey: 'sk-shared-gateway-token',
      baseURL: 'https://gateway.example.com/anthropic',
      apiKeySource: 'platform',
    });
  });

  it('still inherits AI_API_KEY, AI_BASE_URL, and AI_MODEL when the tier specifies the same provider', () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'sk-openai-shared',
      AI_BASE_URL: 'https://proxy.example.com/v1',
      AI_FAST_PROVIDER: 'openai',
    });

    expect(resolveAiProviderConfig(env, null, 'fast')).toEqual({
      enabled: true,
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKey: 'sk-openai-shared',
      baseURL: 'https://proxy.example.com/v1',
      apiKeySource: 'platform',
    });
  });
});
