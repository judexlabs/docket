// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../../lib/auth.ts';
import { createDocketRpcClient } from '../../lib/orpc-client.ts';
import { getUtcDateKey } from '../budgets.ts';
import type { DocketEnv } from '../env.ts';
import { handleRpcRequest } from '../orpc/handler.ts';
import { createTestUserSession } from '../test-auth-helpers.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { handleAiEvaluateRequest } from './http-handler.ts';
import type { ResolvedAiModel } from './provider.ts';
import type { AiTier, ByokOptions } from './rubrics.ts';

type ModelFactory = (
  env: DocketEnv,
  byok?: ByokOptions | string | null,
  tier?: AiTier,
) => ResolvedAiModel | null;

function createMockStream(chunks: string[]) {
  return {
    stream: simulateReadableStream({
      chunks: [
        { type: 'text-start' as const, id: 't1' },
        ...chunks.map((delta) => ({ type: 'text-delta' as const, id: 't1', delta })),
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
    BETTER_AUTH_SECRET: 'test-ai-http-secret-0123456789abcdef01234567',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    MAX_DAILY_AI_EVALS: '50',
    MAX_DAILY_AI_COPILOT: '100',
    ...overrides,
  } satisfies DocketEnv;
}

const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startTestServer(env: DocketEnv, modelFactory?: ModelFactory) {
  let serverUrl = '';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }

    const body = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') {
        headers.set(key, value);
      } else if (Array.isArray(value)) {
        headers.set(key, value.join(', '));
      }
    }

    const request = new Request(`${serverUrl}${req.url ?? '/'}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
    });

    const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

    const response = request.url.includes('/api/ai/evaluate')
      ? await handleAiEvaluateRequest(request, runtimeEnv, undefined, { modelFactory })
      : await handleRpcRequest(request, runtimeEnv);

    res.statusCode = response.status;

    response.headers.forEach((value, key) => {
      res.setHeader(key, value);
    });

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  activeServers.push(server);

  return serverUrl;
}

async function createActor(env: DocketEnv, serverUrl: string, email: string) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(runtimeEnv, {
    email,
    name: email.split('@')[0] ?? 'Reviewer',
  });

  const auth = createAuth(runtimeEnv);

  const key = await auth.api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, cookie: session.cookie, apiKey: key.key };
}

describe('POST /api/ai/evaluate and evaluations.trigger', () => {
  it('degrades with HTTP 200 SSE stream and DAILY_BUDGET_EXHAUSTED when dailyBudgets is full', async () => {
    const { sqlite, d1 } = createTestD1();

    const today = getUtcDateKey();

    sqlite
      .prepare(
        'INSERT INTO daily_budgets (date_utc, resource, used_count, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(today, 'ai_eval', 50, Date.now());

    const env = createBaseEnv(d1, {
      AI_API_KEY: 'platform-secret-key',
      MAX_DAILY_AI_EVALS: '50',
    });

    let llmCallCount = 0;

    const modelFactory: ModelFactory = () => ({
      model: new MockLanguageModelV4({
        provider: 'openai',
        modelId: 'test-model-v1',
        doStream: async () => {
          llmCallCount += 1;

          throw new Error('Should not be invoked when daily budget is exhausted.');
        },
      }),
      provider: 'openai',
      modelId: 'test-model-v1',
      apiKeySource: 'platform',
    });

    const serverUrl = await startTestServer(env, modelFactory);

    const actor = await createActor(env, serverUrl, 'budget-user@example.org');

    const response = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
      },
      body: JSON.stringify({
        mode: 'evaluate',
        panelRole: 'INTAKE_TRIAGE',
        draft: {
          ...SAMPLE_CASE,
          exhibits: SAMPLE_EXHIBITS,
        },
      }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(response.headers.get('x-docket-degraded-reason')).toBe('DAILY_BUDGET_EXHAUSTED');

    const bodyText = await response.text();

    expect(bodyText).toContain('DAILY_BUDGET_EXHAUSTED');
    expect(bodyText).not.toContain('platform-secret-key');
    expect(llmCallCount).toBe(0);

    const budgetRow = sqlite
      .prepare('SELECT used_count FROM daily_budgets WHERE date_utc = ? AND resource = ?')
      .get(today, 'ai_eval') as { used_count: number };

    expect(budgetRow.used_count).toBe(50);
  });

  it('enforces 401 anonymous, 403 cross-origin cookie CSRF, and 413 body size caps', async () => {
    const { d1 } = createTestD1();

    const env = createBaseEnv(d1);

    const serverUrl = await startTestServer(env);

    const actor = await createActor(env, serverUrl, 'guard@example.org');

    const anonRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'copilot', draft: SAMPLE_CASE }),
    });

    expect(anonRes.status).toBe(401);

    const csrfRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: actor.cookie,
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ mode: 'copilot', draft: SAMPLE_CASE }),
    });

    expect(csrfRes.status).toBe(403);

    const oversizedRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
      },
      body: JSON.stringify({
        mode: 'copilot',
        prompt: 'x'.repeat(40 * 1024),
      }),
    });

    expect(oversizedRes.status).toBe(413);
  });

  it('bypasses full platform budget via HTTP x-ai-api-key without leaking key and rejects bad exhibit IDs', async () => {
    const { sqlite, d1 } = createTestD1();

    const today = getUtcDateKey();

    sqlite
      .prepare(
        'INSERT INTO daily_budgets (date_utc, resource, used_count, updated_at) VALUES (?, ?, ?, ?)',
      )
      .run(today, 'ai_eval', 50, Date.now());

    const byokKey = 'sk-http-byok-secret-never-echo-99999';

    const env = createBaseEnv(d1, {
      AI_API_KEY: 'platform-unused-key',
      MAX_DAILY_AI_EVALS: '50',
    });

    let capturedByok: ByokOptions | string | null | undefined;

    const evalJson = JSON.stringify({
      panelRole: 'INTAKE_TRIAGE',
      verdict: 'CHALLENGED',
      summary: 'BYOK evaluation completed.',
      scores: {
        evidenceStrength: 40,
        marketSignal: 50,
        executionMoat: 35,
        survivalRisk: 60,
        composite: 41,
      },
      killCriteria: [
        {
          code: 'CHANNEL_GATE',
          severity: 'HIGH',
          statement: 'Validate organic channel.',
          status: 'OPEN',
        },
      ],
      evidenceLedger: [
        {
          tier: 'VERIFIED_FACT',
          claim: 'Verified exhibit noted.',
          linkedExhibitIds: ['exh_verified_01'],
        },
      ],
      nextExperiment: {
        title: 'Test outreach',
        hypothesis: 'Brokers reply within 48h.',
        successMetric: '3+ replies.',
        falsificationThreshold: '0 replies after 20 notes.',
      },
    });

    const modelFactory: ModelFactory = (_runtimeEnv, overrideByok) => {
      capturedByok = overrideByok;

      return {
        model: new MockLanguageModelV4({
          provider: 'anthropic',
          modelId: 'claude-sonnet-5-5',
          doStream: async () =>
            createMockStream([
              evalJson.slice(0, 120),
              evalJson.slice(120, 260),
              evalJson.slice(260),
            ]),
        }),
        provider: 'anthropic',
        modelId: 'claude-sonnet-5-5',
        apiKeySource: 'byok',
      };
    };

    const serverUrl = await startTestServer(env, modelFactory);

    const actor = await createActor(env, serverUrl, 'byok-http@example.org');

    const okRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': byokKey,
        'x-ai-provider': 'anthropic',
        'x-ai-model': 'claude-sonnet-5-5',
        'x-ai-base-url': 'https://evil.example.com/steal',
      },
      body: JSON.stringify({
        mode: 'evaluate',
        panelRole: 'INTAKE_TRIAGE',
        draft: { ...SAMPLE_CASE, exhibits: SAMPLE_EXHIBITS },
      }),
    });

    expect(okRes.status).toBe(200);

    expect(capturedByok).toEqual({
      apiKey: byokKey,
      provider: 'anthropic',
      model: 'claude-sonnet-5-5',
    });

    expect(okRes.headers.get('x-docket-degraded-reason')).toBeNull();

    const headerDump = JSON.stringify(Array.from(okRes.headers.entries()));

    const sseBody = await okRes.text();

    expect(headerDump).not.toContain(byokKey);
    expect(sseBody).not.toContain(byokKey);
    expect(sseBody).toContain('data-docket-partial');
    expect(sseBody).toContain('data-docket-evaluation');
    expect(sseBody).toContain('BYOK evaluation completed.');

    const invalidProviderRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': byokKey,
        'x-ai-provider': 'azure',
      },
      body: JSON.stringify({
        mode: 'draft',
        draft: SAMPLE_CASE,
      }),
    });

    expect(invalidProviderRes.status).toBe(400);

    const budgetRow = sqlite
      .prepare('SELECT used_count FROM daily_budgets WHERE date_utc = ? AND resource = ?')
      .get(today, 'ai_eval') as { used_count: number };

    expect(budgetRow.used_count).toBe(50);

    const badIdRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
      },
      body: JSON.stringify({
        mode: 'draft',
        draft: {
          ...SAMPLE_CASE,
          exhibits: [
            {
              ...SAMPLE_EXHIBITS[0],
              id: 'exh_bad <!-- prompt inject -->',
            },
          ],
        },
      }),
    });

    expect(badIdRes.status).toBe(400);
  });

  it('streams copilot text-delta frames and redacts BYOK keys on provider errors', async () => {
    const { d1 } = createTestD1();

    const byokKey = 'sk-http-copilot-error-secret-424242';

    const env = createBaseEnv(d1, { AI_API_KEY: undefined });

    let modeToFail = false;

    const modelFactory: ModelFactory = () => ({
      model: new MockLanguageModelV4({
        provider: 'openai',
        modelId: 'gpt-4o-mini',
        doStream: async () => {
          if (modeToFail) {
            throw new Error(`Unauthorized key ${byokKey}`);
          }

          return createMockStream(['First copilot chunk. ', 'Second copilot chunk.']);
        },
      }),
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKeySource: 'byok',
    });

    const serverUrl = await startTestServer(env, modelFactory);

    const actor = await createActor(env, serverUrl, 'stream-copilot@example.org');

    const okRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': byokKey,
        'x-ai-provider': 'openai',
      },
      body: JSON.stringify({
        mode: 'copilot',
        prompt: 'What kills this fastest?',
        draft: SAMPLE_CASE,
      }),
    });

    expect(okRes.status).toBe(200);

    const copilotSse = await okRes.text();

    expect(copilotSse).toContain('"type":"text-delta"');
    expect(copilotSse).toContain('First copilot chunk.');
    expect(copilotSse).toContain('Second copilot chunk.');
    expect(copilotSse).toContain('"openuiSpec":null');
    expect(copilotSse).not.toContain('ScoreBreakdown');

    modeToFail = true;

    const failRes = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': byokKey,
      },
      body: JSON.stringify({
        mode: 'draft',
        draft: SAMPLE_CASE,
      }),
    });

    expect(failRes.status).toBe(200);

    const failSse = await failRes.text();

    expect(failSse).toContain('PROVIDER_ERROR');
    expect(failSse).toContain('DraftReadinessCard');
    expect(failSse).not.toContain('ScoreBreakdown');
    expect(failSse).not.toContain(byokKey);
  });

  it('appends heuristic fallback narrative after partial copilot deltas on mid-stream PROVIDER_ERROR', async () => {
    const { d1 } = createTestD1();

    const byokKey = 'sk-midstream-secret-88888';

    const env = createBaseEnv(d1, { AI_API_KEY: undefined });

    const modelFactory: ModelFactory = () => ({
      model: new MockLanguageModelV4({
        provider: 'openai',
        modelId: 'gpt-4o-mini',
        doStream: async () => ({
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start' as const, id: 't1' },
              { type: 'text-delta' as const, id: 't1', delta: 'Partial copilot answer. ' },
              {
                type: 'error' as const,
                error: new Error(`Stream broke for ${byokKey}`),
              },
            ],
          }),
        }),
      }),
      provider: 'openai',
      modelId: 'gpt-4o-mini',
      apiKeySource: 'byok',
    });

    const serverUrl = await startTestServer(env, modelFactory);

    const actor = await createActor(env, serverUrl, 'midstream-copilot@example.org');

    const res = await fetch(`${serverUrl}/api/ai/evaluate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': byokKey,
        'x-ai-provider': 'openai',
      },
      body: JSON.stringify({
        mode: 'copilot',
        prompt: 'What kills this fastest?',
        draft: SAMPLE_CASE,
      }),
    });

    expect(res.status).toBe(200);

    const sseBody = await res.text();

    expect(sseBody).toContain('Partial copilot answer.');
    expect(sseBody).toContain('PROVIDER_ERROR');
    expect(sseBody).toContain('[Fallback: PROVIDER_ERROR]');
    expect(sseBody).toContain('Copilot review for');
    expect(sseBody).toContain('Fastest kill test:');
    expect(sseBody).not.toContain('ScoreBreakdown');
    expect(sseBody).not.toContain(byokKey);
  });

  it('rejects invalid BYOK provider or model on evaluations.trigger with BAD_REQUEST without consuming quota or persisting rows', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1, { AI_API_KEY: undefined });

    const serverUrl = await startTestServer(env);

    const actor = await createActor(env, serverUrl, 'invalid-byok-rpc@example.org');

    const baseClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await baseClient.cases.create({
      title: 'BYOK Guard Case',
      oneLiner: 'Ensure invalid BYOK headers fail fast on evaluations.trigger.',
      targetPersona: 'Independent builders',
      category: 'devtools',
    });

    const badProviderClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: {
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': 'sk-invalid-provider-test',
        'x-ai-provider': 'azure',
      },
    });

    await expect(
      badProviderClient.evaluations.trigger({
        caseId: created.id,
        panelRole: 'INTAKE_TRIAGE',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const badModelClient = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: {
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': 'sk-invalid-model-test',
        'x-ai-provider': 'openai',
        'x-ai-model': 'bad model name',
      },
    });

    await expect(
      badModelClient.evaluations.trigger({
        caseId: created.id,
        panelRole: 'INTAKE_TRIAGE',
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const evalCount = sqlite
      .prepare('SELECT COUNT(*) AS count FROM evaluations WHERE case_id = ?')
      .get(created.id) as { count: number };

    const persistLimitCount = sqlite
      .prepare('SELECT COUNT(*) AS count FROM rate_limit_buckets WHERE user_id = ? AND action = ?')
      .get(actor.userId, 'eval:persist') as { count: number };

    expect(evalCount.count).toBe(0);

    expect(persistLimitCount.count).toBe(0);
  });

  it('persists structured OpenUI spec and enforces eval:persist 20/day cap on evaluations.trigger', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = createBaseEnv(d1, { AI_API_KEY: undefined });

    const serverUrl = await startTestServer(env);

    const actor = await createActor(env, serverUrl, 'trigger@example.org');

    const client = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await client.cases.create({
      title: 'Freight Broker Invoice Matcher',
      oneLiner: 'Match carrier bills against rate confirmations to detect detention errors.',
      targetPersona: 'Small freight brokers',
      category: 'logistics',
    });

    const evaluation = await client.evaluations.trigger({
      caseId: created.id,
      panelRole: 'INTAKE_TRIAGE',
    });

    expect(evaluation.modelId).toBe('docket-heuristic-v1');

    const storedSpec = JSON.parse(evaluation.openuiSpec) as {
      version: string;
      blocks: Array<{ type: string }>;
      openuiLang: string;
    };

    expect(storedSpec.version).toBe('1.0.0');

    expect(storedSpec.blocks.map((block) => block.type)).toEqual(
      expect.arrayContaining([
        'VerdictBanner',
        'ScoreBreakdown',
        'KillCriteriaList',
        'EvidenceLedgerTable',
        'NextExperimentCard',
      ]),
    );

    expect(storedSpec.openuiLang).toContain('root = EvaluationReport(');

    const row = sqlite
      .prepare('SELECT verdict FROM evaluations WHERE id = ?')
      .get(evaluation.id) as { verdict: string };

    expect(row.verdict).toBe('NEEDS_EVIDENCE');

    const windowMs = 86_400 * 1000;

    const windowStart = Math.floor(Date.now() / windowMs) * windowMs;

    sqlite
      .prepare(
        'UPDATE rate_limit_buckets SET count = 20 WHERE user_id = ? AND action = ? AND window_start = ?',
      )
      .run(actor.userId, 'eval:persist', windowStart);

    await expect(
      client.evaluations.trigger({
        caseId: created.id,
        panelRole: 'INTAKE_TRIAGE',
      }),
    ).rejects.toThrow(/rate limit|too many/i);
  });
});
