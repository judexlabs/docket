// @vitest-environment node
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { getUtcDateKey } from '../budgets.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { runStructuredEvaluation } from './evaluate.ts';

type CapturedCall = Parameters<MockLanguageModelV4['doGenerate']>[0];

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

function createNarrativeModel(capturedCalls: CapturedCall[]) {
  return new MockLanguageModelV4({
    provider: 'openai',
    modelId: 'test-model-v1',
    doGenerate: async (callOptions) => {
      capturedCalls.push(callOptions);

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              reply: 'Validate invoice PDF access before writing parsers.',
              nextExperiment: {
                title: 'Collect 5 redacted carrier invoices',
                hypothesis: 'Brokers feel pain enough to share redacted PDFs.',
                successMetric: '3+ valid PDF pairs received.',
                falsificationThreshold: 'Zero invoices shared after 15 outreach messages.',
              },
            }),
          },
        ],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: 80, noCache: 80, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: 120, text: 120, reasoning: 0 },
        },
        warnings: [],
      };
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
        model: createNarrativeModel(capturedCalls),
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

    const modelFactory = () => ({
      model: createNarrativeModel(capturedCalls),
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
        modelFactory,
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
      modelFactory,
    });

    const blockedCopilot = await runStructuredEvaluation({
      mode: 'copilot',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env,
      db,
      userId: 'usr_shared_01',
      modelFactory,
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
          doGenerate: async () => {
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
          doGenerate: async () => {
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
          doGenerate: async () => ({
            content: [
              {
                type: 'text',
                text: JSON.stringify({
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
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: { total: 80, noCache: 80, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 120, text: 120, reasoning: 0 },
            },
            warnings: [],
          }),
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
        doGenerate: async (callOptions) => {
          capturedCalls.push(callOptions);

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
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
              },
            ],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: { total: 80, noCache: 80, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 120, text: 120, reasoning: 0 },
            },
            warnings: [],
          };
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
