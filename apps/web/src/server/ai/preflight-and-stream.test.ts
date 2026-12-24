// @vitest-environment node
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import type { DocketEnv } from '../env.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { streamStructuredEvaluation } from './evaluate.ts';
import { prepareAiExecution } from './preflight.ts';

const SAMPLE_CASE = {
  id: 'case_preflight_01',
  title: 'Automated Schema Drift Alerting',
  oneLiner: 'Detect breaking upstream webhook payload changes before incidents hit prod.',
  targetPersona: 'Backend engineering leads',
  category: 'devtools',
};

const SAMPLE_EXHIBITS = [
  {
    id: 'exh_preflight_01',
    signalType: 'USER_COMPLAINT' as const,
    sourceUrl: 'https://example.com/webhook-drift',
    excerptText: 'Silent webhook field renames broke billing sync twice this quarter.',
    verificationStatus: 'VERIFIED' as const,
  },
];

function createBaseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-preflight-secret-0123456789abcdef012345',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    ...overrides,
  } satisfies DocketEnv;
}

describe('preflight tier-key redaction and copilot error ordering', () => {
  it('includes AI_FAST_API_KEY and AI_PANEL_API_KEY in secretsToRedact and redacts them in warnings and output', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const fastKey = 'sk-fast-tier-secret-1234567890';

    const panelKey = 'sk-panel-tier-secret-0987654321';

    const env = createBaseEnv(d1, {
      AI_FAST_API_KEY: fastKey,
      AI_PANEL_API_KEY: panelKey,
      ENABLE_AI_EVALUATIONS: 'false',
    });

    const plan = await prepareAiExecution({
      mode: 'copilot',
      panelRole: 'INTAKE_TRIAGE',
      env,
      db,
    });

    expect(plan.secretsToRedact).toEqual(expect.arrayContaining([fastKey, panelKey]));

    const warnings: string[] = [];

    const enabledEnv = createBaseEnv(d1, {
      AI_FAST_API_KEY: fastKey,
      AI_PANEL_API_KEY: panelKey,
    });

    const errorResult = await streamStructuredEvaluation({
      mode: 'copilot',
      panelRole: 'INTAKE_TRIAGE',
      caseData: SAMPLE_CASE,
      exhibits: SAMPLE_EXHIBITS,
      env: enabledEnv,
      db,
      onWarning: (msg) => warnings.push(msg),
      modelFactory: () => ({
        model: new MockLanguageModelV4({
          provider: 'openai',
          modelId: 'test-model-v1',
          doStream: async () => {
            throw new Error(`Rejected ${fastKey} and ${panelKey}`);
          },
        }),
        provider: 'openai',
        modelId: 'test-model-v1',
        apiKeySource: 'platform',
      }),
    });

    expect(errorResult.degradedReason).toBe('PROVIDER_ERROR');
    expect(warnings[0]).not.toContain(fastKey);
    expect(warnings[0]).not.toContain(panelKey);
    expect(warnings[0]).toContain('[REDACTED_KEY]');

    const outputDeltas: string[] = [];

    const outputResult = await streamStructuredEvaluation(
      {
        mode: 'copilot',
        panelRole: 'INTAKE_TRIAGE',
        caseData: SAMPLE_CASE,
        exhibits: SAMPLE_EXHIBITS,
        env: enabledEnv,
        db,
        modelFactory: () => ({
          model: new MockLanguageModelV4({
            provider: 'openai',
            modelId: 'test-model-v1',
            doStream: async () => ({
              stream: simulateReadableStream({
                chunks: [
                  { type: 'text-start', id: 't1' },
                  { type: 'text-delta', id: 't1', delta: `Keys: ${fastKey} / ${panelKey}` },
                  { type: 'text-end', id: 't1' },
                  {
                    type: 'finish',
                    finishReason: { unified: 'stop', raw: 'stop' },
                    usage: {
                      inputTokens: { total: 10, noCache: 10, cacheRead: 0, cacheWrite: 0 },
                      outputTokens: { total: 10, text: 10, reasoning: 0 },
                    },
                  },
                ],
              }),
            }),
          }),
          provider: 'openai',
          modelId: 'test-model-v1',
          apiKeySource: 'platform',
        }),
      },
      { onTextDelta: (delta) => outputDeltas.push(delta) },
    );

    expect(outputResult.assistantText).not.toContain(fastKey);
    expect(outputResult.assistantText).not.toContain(panelKey);
    expect(outputDeltas.join('')).toContain('[REDACTED_KEY]');
  });

  it('throws streamError before flushing buffered copilot secret redactor tail', async () => {
    const { d1 } = createTestD1();

    const db = createDb(d1);

    const fastKey = 'sk-fast-partial-secret-abcdef';

    const env = createBaseEnv(d1, { AI_FAST_API_KEY: fastKey });

    const emittedDeltas: string[] = [];

    const warnings: string[] = [];

    const result = await streamStructuredEvaluation(
      {
        mode: 'copilot',
        panelRole: 'INTAKE_TRIAGE',
        caseData: SAMPLE_CASE,
        exhibits: SAMPLE_EXHIBITS,
        env,
        db,
        onWarning: (msg) => warnings.push(msg),
        modelFactory: () => ({
          model: new MockLanguageModelV4({
            provider: 'openai',
            modelId: 'test-model-v1',
            doStream: async () => ({
              stream: simulateReadableStream({
                chunks: [
                  { type: 'text-start', id: 't1' },
                  { type: 'text-delta', id: 't1', delta: 'sk-fast-part' },
                  { type: 'error', error: new Error(`Stream broke with ${fastKey}`) },
                ],
              }),
            }),
          }),
          provider: 'openai',
          modelId: 'test-model-v1',
          apiKeySource: 'platform',
        }),
      },
      { onTextDelta: (delta) => emittedDeltas.push(delta) },
    );

    expect(result.degraded).toBe(true);
    expect(result.degradedReason).toBe('PROVIDER_ERROR');
    expect(emittedDeltas).toEqual([]);
    expect(warnings[0]).not.toContain(fastKey);
    expect(warnings[0]).toContain('[REDACTED_KEY]');
  });
});
