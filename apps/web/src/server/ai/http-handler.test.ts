// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createAuth } from '../../lib/auth.ts';
import { createDocketRpcClient } from '../../lib/orpc-client.ts';
import { getUtcDateKey } from '../budgets.ts';
import type { DocketEnv } from '../env.ts';
import { handleRpcRequest } from '../orpc/handler.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { handleAiEvaluateRequest } from './http-handler.ts';
import type { ResolvedAiModel } from './provider.ts';

type ModelFactory = (env: DocketEnv, byokApiKey?: string | null) => ResolvedAiModel | null;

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
  const auth = createAuth({ ...env, BETTER_AUTH_URL: serverUrl });

  const signUp = await auth.handler(
    new Request(`${serverUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'strong-password-12345',
        name: email.split('@')[0] ?? 'Reviewer',
      }),
    }),
  );

  const cookie = (signUp.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

  const payload = (await signUp.json()) as { user: { id: string } };

  const key = await auth.api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: payload.user.id,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: payload.user.id, cookie, apiKey: key.key };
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
        doGenerate: async () => {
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

    let capturedKey: string | null | undefined;

    const modelFactory: ModelFactory = (_runtimeEnv, overrideKey) => {
      capturedKey = overrideKey;

      return {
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
      },
      body: JSON.stringify({
        mode: 'evaluate',
        panelRole: 'INTAKE_TRIAGE',
        draft: { ...SAMPLE_CASE, exhibits: SAMPLE_EXHIBITS },
      }),
    });

    expect(okRes.status).toBe(200);
    expect(capturedKey).toBe(byokKey);
    expect(okRes.headers.get('x-docket-degraded-reason')).toBeNull();

    const headerDump = JSON.stringify(Array.from(okRes.headers.entries()));

    const sseBody = await okRes.text();

    expect(headerDump).not.toContain(byokKey);
    expect(sseBody).not.toContain(byokKey);
    expect(sseBody).toContain('BYOK evaluation completed.');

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
