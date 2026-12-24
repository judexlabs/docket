// @vitest-environment node
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { getUtcDateKey } from '../budgets.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { runStructuredEvaluation } from './evaluate.ts';
import { createAiLanguageModel, resolveAiProviderConfig } from './provider.ts';
import { buildPanelRoleInstructions, resolveAiTier } from './rubrics.ts';

type CapturedCall = Parameters<MockLanguageModelV4['doStream']>[0];

function streamTextPayload(payload: string) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'text-start' as const, id: 't1' },
        { type: 'text-delta' as const, id: 't1', delta: payload },
        { type: 'text-end' as const, id: 't1' },
        {
          type: 'finish' as const,
          finishReason: { unified: 'stop' as const, raw: 'stop' },
          usage: {
            inputTokens: { total: 80, noCache: 80, cacheRead: 0, cacheWrite: 0 },
            outputTokens: { total: 120, text: 120, reasoning: 0 },
          },
        },
      ],
    }),
  };
}

const SAMPLE_CASE = {
  id: 'case_quota_01',
  title: 'Automated Invoice Reconciliation for Small Freight Brokers',
  oneLiner: 'Match carrier bills of lading against dispatcher quotes to catch billing drift.',
  targetPersona: 'Independent freight brokerages (5-30 staff)',
  category: 'logistics',
};

const SAMPLE_EXHIBITS = [
  {
    id: 'exh_verified_01',
    signalType: 'USER_COMPLAINT' as const,
    sourceUrl: 'https://example.com/forum/freight-billing-errors',
    excerptText: 'We lose roughly four hours a week checking detention fees across carrier PDFs.',
    verificationStatus: 'VERIFIED' as const,
  },
];

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-ai-quota-secret-0123456789abcdef012345',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    MAX_DAILY_AI_EVALS: '50',
    MAX_DAILY_AI_COPILOT: '100',
    ...overrides,
  } satisfies DocketEnv;
}

function insertUser(sqlite: ReturnType<typeof createTestD1>['sqlite'], id: string, handle: string) {
  const now = Date.now();

  sqlite
    .prepare(
      'INSERT INTO user (id, name, email, email_verified, handle, reputation_score, role, banned, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(id, handle, `${handle}@example.org`, 1, handle, 0, 'user', 0, now, now);
}

function countRows(sqlite: ReturnType<typeof createTestD1>['sqlite'], table: string) {
  const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };

  return row.count;
}

function createDraftModel(capturedCalls: CapturedCall[]) {
  return new MockLanguageModelV4({
    provider: 'openai',
    modelId: 'test-model-v1',
    doStream: async (callOptions) => {
      capturedCalls.push(callOptions);

      return streamTextPayload(
        JSON.stringify({
          readiness: 'NEEDS_EVIDENCE',
          missingSignals: ['Verified broker invoice sample'],
          weakAssumptions: ['Brokers will email PDFs before TMS integration'],
          suggestedSearchQueries: ['"freight broker" detention invoice manual'],
          summary: 'Validate invoice PDF access before writing parsers.',
          nextExperiment: {
            title: 'Collect 5 redacted carrier invoices',
            hypothesis: 'Brokers feel pain enough to share redacted PDFs.',
            successMetric: '3+ valid PDF pairs received.',
            falsificationThreshold: 'Zero invoices shared after 15 outreach messages.',
          },
        }),
      );
    },
  });
}

function createCopilotModel(capturedCalls: CapturedCall[]) {
  return new MockLanguageModelV4({
    provider: 'openai',
    modelId: 'test-model-v1',
    doStream: async (callOptions) => {
      capturedCalls.push(callOptions);

      return streamTextPayload('Validate invoice PDF access before writing parsers.');
    },
  });
}

describe('AI quota ordering, shared copilot cap, and secret redaction', () => {
  it('checks global daily budget read-only first without consuming user quota', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    insertUser(sqlite, 'usr_global_01', 'global-user');

    sqlite
      .prepare(
        'INSERT INTO daily_budgets (date_utc, resource, used_count, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(getUtcDateKey(), 'ai_eval', 50, Date.now());

    const env = createBaseEnv(d1, { AI_API_KEY: 'platform-secret-key', MAX_DAILY_AI_EVALS: '50' });

    const capturedCalls: CapturedCall[] = [];

    const result = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_global_01',
      modelFactory: () => ({
        model: createCopilotModel(capturedCalls),
        provider: 'openai',
        modelId: 'test-model-v1',
        apiKeySource: 'platform',
      }),
    });

    expect(result.degradedReason).toBe('DAILY_BUDGET_EXHAUSTED');
    expect(capturedCalls).toHaveLength(0);
    expect(countRows(sqlite, 'rate_limit_buckets')).toBe(0);
  });

  it('enforces shared 5/day draft+copilot user limit without draining global daily_budgets on retries', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    insertUser(sqlite, 'usr_shared_01', 'shared-user');

    const env = createBaseEnv(d1, { AI_API_KEY: 'platform-key' });

    const capturedCalls: CapturedCall[] = [];

    const draftFactory = () => ({
      model: createDraftModel(capturedCalls),
      provider: 'openai' as const,
      modelId: 'test-model-v1',
      apiKeySource: 'platform' as const,
    });

    const copilotFactory = () => ({
      model: createCopilotModel(capturedCalls),
      provider: 'openai' as const,
      modelId: 'test-model-v1',
      apiKeySource: 'platform' as const,
    });

    const modes = ['draft', 'draft', 'draft', 'copilot', 'copilot'] as const;

    for (const mode of modes) {
      const response = await runStructuredEvaluation({
        mode,
        caseData: SAMPLE_CASE,
        exhibits: SAMPLE_EXHIBITS,
        prompt: 'What would kill this fastest?',
        env,
        db,
        userId: 'usr_shared_01',
        modelFactory: mode === 'draft' ? draftFactory : copilotFactory,
      });

      expect(response.degraded).toBe(false);
    }

    const blockedDraft = await runStructuredEvaluation({
      mode: 'draft',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_shared_01',
      modelFactory: draftFactory,
    });

    const blockedCopilot = await runStructuredEvaluation({
      mode: 'copilot',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_shared_01',
      modelFactory: copilotFactory,
    });

    expect(blockedDraft.degradedReason).toBe('USER_DAILY_LIMIT');
    expect(blockedCopilot.degradedReason).toBe('USER_DAILY_LIMIT');
    expect(capturedCalls).toHaveLength(5);

    const budgetRow = sqlite
      .prepare('SELECT used_count FROM daily_budgets WHERE date_utc = ? AND resource = ?')
      .get(getUtcDateKey(), 'ai_copilot') as { used_count: number };

    expect(budgetRow.used_count).toBe(5);
    expect(countRows(sqlite, 'cases')).toBe(0);
    expect(countRows(sqlite, 'evaluations')).toBe(0);
  });

  it('redacts both platform AI_API_KEY and BYOK key on provider errors and LLM output fields', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const platformKey = 'sk-platform-secret-never-expose-11111';

    const byokKey = 'sk-byok-secret-never-expose-22222';

    const env = createBaseEnv(d1, { AI_API_KEY: platformKey });

    const warnings: string[] = [];

    const platformErrorResult = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      onWarning: (message) => warnings.push(message),
      modelFactory: () => ({
        model: new MockLanguageModelV4({
          provider: 'openai',
          modelId: 'test-model-v1',
          doStream: async () => {
            throw new Error(`Provider rejected ${platformKey}`);
          },
        }),
        provider: 'openai',
        modelId: 'test-model-v1',
        apiKeySource: 'platform',
      }),
    });

    const byokErrorResult = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      byokApiKey: byokKey,
      onWarning: (message) => warnings.push(message),
      modelFactory: () => ({
        model: new MockLanguageModelV4({
          provider: 'openai',
          modelId: 'test-model-v1',
          doStream: async () => {
            throw new Error(`Provider rejected ${platformKey} and ${byokKey}`);
          },
        }),
        provider: 'openai',
        modelId: 'test-model-v1',
        apiKeySource: 'byok',
      }),
    });

    expect(platformErrorResult.degradedReason).toBe('PROVIDER_ERROR');
    expect(byokErrorResult.degradedReason).toBe('PROVIDER_ERROR');
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).not.toContain(platformKey);
    expect(warnings[0]).toContain('[REDACTED_KEY]');
    expect(warnings[1]).not.toContain(platformKey);
    expect(warnings[1]).not.toContain(byokKey);
    expect(warnings[1]).toContain('[REDACTED_KEY]');

    const outputResult = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      byokApiKey: byokKey,
      modelFactory: () => ({
        model: new MockLanguageModelV4({
          provider: 'openai',
          modelId: 'test-model-v1',
          doStream: async () =>
            streamTextPayload(
              JSON.stringify({
                panelRole: 'INTAKE_TRIAGE',
                verdict: 'CHALLENGED',
                summary: `Summary echoed ${platformKey} and ${byokKey}`,
                scores: {
                  evidenceStrength: 40,
                  marketSignal: 45,
                  executionMoat: 35,
                  survivalRisk: 60,
                  composite: 40,
                },
                killCriteria: [
                  {
                    code: `CODE_${platformKey}`,
                    severity: 'HIGH',
                    statement: `Statement echoed ${byokKey}`,
                    status: 'OPEN',
                  },
                ],
                evidenceLedger: [
                  {
                    tier: 'UNSUPPORTED',
                    claim: `Claim echoed ${platformKey} and ${byokKey}`,
                    linkedExhibitIds: [],
                  },
                ],
                nextExperiment: {
                  title: `Experiment ${platformKey}`,
                  hypothesis: `Hypothesis ${byokKey}`,
                  successMetric: '3 verified replies.',
                  falsificationThreshold: '0 replies after 20 notes.',
                },
              }),
            ),
        }),
        provider: 'openai',
        modelId: 'test-model-v1',
        apiKeySource: 'byok',
      }),
    });

    const serialized = JSON.stringify(outputResult);

    expect(serialized).not.toContain(platformKey);
    expect(serialized).not.toContain(byokKey);
    expect(serialized).toContain('[REDACTED_KEY]');
  });

  it('caps evaluate at 2/day per user without draining global daily_budgets on retry', async () => {
    const { sqlite, d1 } = createTestD1();

    const db = createDb(d1);

    insertUser(sqlite, 'usr_eval_cap', 'eval-cap');

    const env = createBaseEnv(d1, { AI_API_KEY: 'platform-key' });

    const capturedCalls: CapturedCall[] = [];

    const modelFactory = () => ({
      model: new MockLanguageModelV4({
        provider: 'openai',
        modelId: 'test-model-v1',
        doStream: async (callOptions) => {
          capturedCalls.push(callOptions);

          return streamTextPayload(
            JSON.stringify({
              panelRole: 'INTAKE_TRIAGE',
              verdict: 'NEEDS_EVIDENCE',
              summary: 'Need verified exhibits.',
              scores: {
                evidenceStrength: 20,
                marketSignal: 30,
                executionMoat: 30,
                survivalRisk: 70,
                composite: 28,
              },
              killCriteria: [
                {
                  code: 'NO_VERIFIED_SIGNAL',
                  severity: 'CRITICAL',
                  statement: 'Need verified pain signal.',
                  status: 'OPEN',
                },
              ],
              evidenceLedger: [
                {
                  tier: 'UNSUPPORTED',
                  claim: 'Unverified claim.',
                  linkedExhibitIds: [],
                },
              ],
              nextExperiment: {
                title: 'Verify first exhibit',
                hypothesis: 'Pain exists publicly.',
                successMetric: '1 verified source.',
                falsificationThreshold: '0 sources after 10 searches.',
              },
            }),
          );
        },
      }),
      provider: 'openai' as const,
      modelId: 'test-model-v1',
      apiKeySource: 'platform' as const,
    });

    await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_eval_cap',
      modelFactory,
    });

    await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_eval_cap',
      modelFactory,
    });

    const third = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_eval_cap',
      modelFactory,
    });

    const fourth = await runStructuredEvaluation({
      mode: 'evaluate',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_eval_cap',
      modelFactory,
    });

    expect(third.degradedReason).toBe('USER_DAILY_LIMIT');
    expect(fourth.degradedReason).toBe('USER_DAILY_LIMIT');
    expect(capturedCalls).toHaveLength(2);

    const budgetRow = sqlite
      .prepare('SELECT used_count FROM daily_budgets WHERE date_utc = ? AND resource = ?')
      .get(getUtcDateKey(), 'ai_eval') as { used_count: number };

    expect(budgetRow.used_count).toBe(2);
  });
});

describe('multi-provider dual-tier routing, safe BYOK, and red-team rubrics', () => {
  it('routes fast and panel tiers cleanly with M1 fallbacks', () => {
    const { d1 } = createTestD1();

    expect(resolveAiTier('draft', 'MOAT_RED_TEAM')).toBe('fast');
    expect(resolveAiTier('copilot', 'DISTRIBUTION_RED_TEAM')).toBe('fast');
    expect(resolveAiTier('evaluate', 'INTAKE_TRIAGE')).toBe('fast');
    expect(resolveAiTier('evaluate', 'DISTRIBUTION_RED_TEAM')).toBe('panel');
    expect(resolveAiTier('evaluate', 'MONETIZATION_RED_TEAM')).toBe('panel');
    expect(resolveAiTier('evaluate', 'MOAT_RED_TEAM')).toBe('panel');

    const dualEnv = createBaseEnv(d1, {
      AI_PROVIDER: 'openai-compatible',
      AI_MODEL: 'base-fallback-model',
      AI_API_KEY: 'sk-base-key',
      AI_BASE_URL: 'https://gateway.example.com/v1',
      AI_FAST_PROVIDER: 'anthropic',
      AI_FAST_API_KEY: 'sk-fast-anthropic',
      AI_MODEL_FAST: 'fast-model-id',
      AI_PANEL_PROVIDER: 'google',
      AI_PANEL_API_KEY: 'sk-panel-google',
      AI_MODEL_PANEL: 'panel-model-id',
      AI_PANEL_BASE_URL: 'https://panel-gw.example.com/v1',
    });

    const fastConfig = resolveAiProviderConfig(dualEnv, null, 'fast');

    expect(fastConfig).toEqual({
      enabled: true,
      provider: 'anthropic',
      modelId: 'fast-model-id',
      apiKey: 'sk-fast-anthropic',
      baseURL: undefined,
      apiKeySource: 'platform',
    });

    const panelConfig = resolveAiProviderConfig(dualEnv, null, 'panel');

    expect(panelConfig).toEqual({
      enabled: true,
      provider: 'google',
      modelId: 'panel-model-id',
      apiKey: 'sk-panel-google',
      baseURL: 'https://panel-gw.example.com/v1',
      apiKeySource: 'platform',
    });

    const m1Env = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'sk-m1-key',
      AI_BASE_URL: 'https://m1-gw.example.com/v1',
    });

    expect(resolveAiProviderConfig(m1Env, null, 'fast')).toEqual({
      enabled: true,
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKey: 'sk-m1-key',
      baseURL: 'https://m1-gw.example.com/v1',
      apiKeySource: 'platform',
    });

    expect(resolveAiProviderConfig(m1Env, null, 'panel')).toEqual({
      enabled: true,
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKey: 'sk-m1-key',
      baseURL: 'https://m1-gw.example.com/v1',
      apiKeySource: 'platform',
    });

    const modelOverrideEnv = createBaseEnv(d1, {
      AI_PROVIDER: 'openai',
      AI_MODEL: 'gpt-4o-mini',
      AI_API_KEY: 'sk-m1-key',
      AI_MODEL_FAST: 'fast-override-model',
      AI_MODEL_PANEL: 'panel-override-model',
    });

    expect(resolveAiProviderConfig(modelOverrideEnv, null, 'fast')).toMatchObject({
      enabled: true,
      provider: 'openai',
      modelId: 'fast-override-model',
      apiKey: 'sk-m1-key',
    });

    expect(resolveAiProviderConfig(modelOverrideEnv, null, 'panel')).toMatchObject({
      enabled: true,
      provider: 'openai',
      modelId: 'panel-override-model',
      apiKey: 'sk-m1-key',
    });
  });

  it('instantiates native openai, anthropic, google, and openai-compatible providers', () => {
    const { d1 } = createTestD1();

    const cases = [
      {
        env: createBaseEnv(d1, { AI_PROVIDER: 'openai', AI_API_KEY: 'sk-openai-test' }),
        expectedProvider: 'openai',
      },
      {
        env: createBaseEnv(d1, { AI_PROVIDER: 'anthropic', AI_API_KEY: 'sk-ant-test' }),
        expectedProvider: 'anthropic',
      },
      {
        env: createBaseEnv(d1, { AI_PROVIDER: 'google', AI_API_KEY: 'sk-google-test' }),
        expectedProvider: 'google',
      },
      {
        env: createBaseEnv(d1, {
          AI_PROVIDER: 'openai-compatible',
          AI_API_KEY: 'sk-compat-test',
          AI_BASE_URL: 'https://gateway.example.com/v1',
        }),
        expectedProvider: 'openai-compatible',
      },
    ] as const;

    for (const testCase of cases) {
      const resolved = createAiLanguageModel(testCase.env);

      expect(resolved).not.toBeNull();
      expect(resolved?.provider).toBe(testCase.expectedProvider);
      expect(resolved?.apiKeySource).toBe('platform');
      expect(resolved?.modelId.length).toBeGreaterThanOrEqual(2);
      expect(resolved?.model).toBeTruthy();
    }
  });

  it('enforces safe BYOK provider whitelist, model regex, and hardcoded openrouter baseURL', () => {
    const { d1 } = createTestD1();

    const envWithPlatformBase = createBaseEnv(d1, {
      AI_PROVIDER: 'openai-compatible',
      AI_API_KEY: 'sk-platform-key',
      AI_BASE_URL: 'https://platform-gateway.example.com/v1',
    });

    expect(resolveAiProviderConfig(envWithPlatformBase, 'sk-string-byok')).toMatchObject({
      enabled: true,
      provider: 'openai',
      apiKey: 'sk-string-byok',
      baseURL: undefined,
      apiKeySource: 'byok',
    });

    for (const provider of ['openai', 'anthropic', 'google'] as const) {
      const config = resolveAiProviderConfig(envWithPlatformBase, {
        apiKey: `sk-${provider}-byok`,
        provider,
        model: 'valid_model.v1:beta',
      });

      expect(config).toEqual({
        enabled: true,
        provider,
        modelId: 'valid_model.v1:beta',
        apiKey: `sk-${provider}-byok`,
        baseURL: undefined,
        apiKeySource: 'byok',
      });

      expect(
        createAiLanguageModel(envWithPlatformBase, {
          apiKey: `sk-${provider}-byok`,
          provider,
          model: 'valid_model.v1:beta',
        }),
      ).not.toBeNull();
    }

    const forgedByok = {
      apiKey: 'sk-or-user-byok',
      provider: 'openrouter',
      model: 'anthropic/claude-sonnet-4.5',
      baseURL: 'https://evil.example.com/steal-key',
    };

    const openrouterConfig = resolveAiProviderConfig(envWithPlatformBase, forgedByok);

    expect(openrouterConfig).toEqual({
      enabled: true,
      provider: 'openrouter',
      modelId: 'anthropic/claude-sonnet-4.5',
      apiKey: 'sk-or-user-byok',
      baseURL: 'https://openrouter.ai/api/v1',
      apiKeySource: 'byok',
    });

    expect(createAiLanguageModel(envWithPlatformBase, forgedByok)?.provider).toBe('openrouter');

    for (const invalidProvider of ['azure', 'openai-compatible', 'https://evil.example.com']) {
      expect(
        resolveAiProviderConfig(envWithPlatformBase, {
          apiKey: 'sk-user-byok',
          provider: invalidProvider,
        }),
      ).toEqual({
        enabled: false,
        reason: 'INVALID_CONFIG',
        apiKeySource: 'none',
      });
    }

    for (const invalidModel of ['x', 'bad model name', 'foo?bar=1', 'a'.repeat(101), 'm\ninject']) {
      expect(
        resolveAiProviderConfig(envWithPlatformBase, {
          apiKey: 'sk-user-byok',
          provider: 'openai',
          model: invalidModel,
        }),
      ).toEqual({
        enabled: false,
        reason: 'INVALID_CONFIG',
        apiKeySource: 'none',
      });
    }
  });

  it('builds distinct adversarial checklists and scoring anchors for all 4 panel roles', () => {
    const roles = [
      'INTAKE_TRIAGE',
      'DISTRIBUTION_RED_TEAM',
      'MONETIZATION_RED_TEAM',
      'MOAT_RED_TEAM',
    ] as const;

    const instructions = roles.map((role) => buildPanelRoleInstructions(role));

    expect(new Set(instructions).size).toBe(4);
    expect(instructions[0]).toMatch(/falsif/i);
    expect(instructions[0]).toMatch(/frequency|recurring/i);
    expect(instructions[1]).toMatch(/channel|distribution|wedge/i);
    expect(instructions[1]).toMatch(/gatekeeper/i);
    expect(instructions[2]).toMatch(/buyer|willingness to pay|budget/i);
    expect(instructions[2]).toMatch(/free|substitute|alternative/i);
    expect(instructions[3]).toMatch(/incumbent|absorb|clone/i);
    expect(instructions[3]).toMatch(/switching cost/i);

    for (const text of instructions) {
      expect(text).toMatch(/0.?39|0–39|0-39/);
      expect(text).toMatch(/40.?69|40–69|40-69/);
      expect(text).toMatch(/70.?100|70–100|70-100/);
    }
  });
});
