// @vitest-environment node
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { EvaluationVerdict, PanelRole } from '@judexlabs/docket-protocol';
import { simulateReadableStream } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { createDb } from '../../db/index.ts';
import { createAuth } from '../../lib/auth.ts';
import { createDocketRpcClient } from '../../lib/orpc-client.ts';
import { getDailyBudgetUsed } from '../budgets.ts';
import type { DocketEnv } from '../env.ts';
import { handleRpcRequest } from '../orpc/handler.ts';
import { executePanelWorkflowSteps, type PanelReviewParams } from '../panel/executor.ts';
import { finalizePanelRun } from '../panel/snapshot.ts';
import { createTestUserSession } from '../test-auth-helpers.ts';
import { createTestD1 } from '../test-sqlite-d1.ts';
import { handleAiPanelRequest } from './panel-http-handler.ts';
import type { ResolvedAiModel } from './provider.ts';
import type { AiTier, ByokOptions } from './rubrics.ts';

type ModelFactory = (
  env: DocketEnv,
  byok?: ByokOptions | string | null,
  tier?: AiTier,
) => ResolvedAiModel | null;

function seatPayload(
  role: PanelRole,
  verdict: EvaluationVerdict,
  composite: number,
  exhId?: string,
) {
  return JSON.stringify({
    panelRole: role,
    verdict,
    summary: `${role} assessed verdict ${verdict}.`,
    scores: {
      evidenceStrength: composite,
      marketSignal: composite,
      executionMoat: composite,
      survivalRisk: Math.max(0, Math.min(100, 100 - composite)),
      composite,
    },
    killCriteria: [],
    evidenceLedger: [
      {
        tier: exhId ? 'VERIFIED_FACT' : 'UNSUPPORTED',
        claim: `Grounded claim for ${role}.`,
        linkedExhibitIds: exhId ? [exhId] : [],
      },
    ],
    nextExperiment: {
      title: `Validate ${role}`,
      hypothesis: 'Testing the highest-uncertainty assumption reduces wasted build effort.',
      successMetric: '3+ verified buyer signals.',
      falsificationThreshold: 'Zero replies after 15 targeted notes.',
    },
  });
}

function roleFromPrompt(prompt: unknown) {
  const raw = JSON.stringify(prompt);

  if (raw.includes('DISTRIBUTION_RED_TEAM')) return 'DISTRIBUTION_RED_TEAM' as const;

  if (raw.includes('MONETIZATION_RED_TEAM')) return 'MONETIZATION_RED_TEAM' as const;

  if (raw.includes('MOAT_RED_TEAM')) return 'MOAT_RED_TEAM' as const;

  return 'INTAKE_TRIAGE' as const;
}

function makeModelFactory(opts: {
  verdicts: Partial<Record<PanelRole, EvaluationVerdict>>;
  composites?: Partial<Record<PanelRole, number>>;
  failRoles?: PanelRole[];
  exhibitId?: string;
}) {
  const failing = new Set(opts.failRoles ?? []);

  return ((_env, byok, tier) => {
    const modelId = tier === 'panel' ? 'panel-mock-v1' : 'fast-mock-v1';

    const model = new MockLanguageModelV4({
      provider: 'openai',
      modelId,
      doStream: async (callOptions) => {
        const role = roleFromPrompt(callOptions.prompt);

        if (failing.has(role)) throw new Error(`Provider failure on ${role} sk-byok-secret`);

        const verdict = opts.verdicts[role] ?? 'NEEDS_EVIDENCE';
        const composite = opts.composites?.[role] ?? (verdict === 'VIABLE' ? 76 : 42);
        const text = seatPayload(role, verdict, composite, opts.exhibitId);

        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'text-start' as const, id: 't1' },
              { type: 'text-delta' as const, id: 't1', delta: text },
              { type: 'text-end' as const, id: 't1' },
              {
                type: 'finish' as const,
                finishReason: { unified: 'stop' as const, raw: 'stop' },
                usage: {
                  inputTokens: { total: 40, noCache: 40, cacheRead: 0, cacheWrite: 0 },
                  outputTokens: { total: 80, text: 80, reasoning: 0 },
                },
              },
            ],
          }),
        };
      },
    });

    const hasByok = typeof byok === 'string' ? byok.length > 0 : Boolean(byok?.apiKey?.trim());

    return { model, provider: 'openai', modelId, apiKeySource: hasByok ? 'byok' : 'platform' };
  }) satisfies ModelFactory;
}

function baseEnv(d1: DocketEnv['DB'], overrides: Partial<DocketEnv> = {}) {
  return {
    DB: d1,
    BETTER_AUTH_SECRET: 'test-panel-secret-0123456789abcdef0123456789',
    BETTER_AUTH_URL: 'http://127.0.0.1:0',
    ENABLE_SIGNUPS: 'true',
    ENABLE_AI_EVALUATIONS: 'true',
    MAX_DAILY_AI_EVALS: '50',
    MAX_DAILY_AI_COPILOT: '100',
    MAX_DAILY_WORKFLOW_RUNS: '100',
    ...overrides,
  } satisfies DocketEnv;
}

const activeServers: Array<ReturnType<typeof createServer>> = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

async function startServer(env: DocketEnv, modelFactory?: ModelFactory) {
  let serverUrl = '';

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];

    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));

    const headers = new Headers();

    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === 'string') headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(', '));
    }

    const request = new Request(`${serverUrl}${req.url ?? '/'}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
    });

    const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

    const response = request.url.includes('/api/ai/panel')
      ? await handleAiPanelRequest(request, runtimeEnv, undefined, { modelFactory })
      : await handleRpcRequest(request, runtimeEnv);

    res.statusCode = response.status;

    response.headers.forEach((value, key) => res.setHeader(key, value));

    res.end(Buffer.from(await response.arrayBuffer()));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  serverUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  activeServers.push(server);

  return serverUrl;
}

async function createActor(env: DocketEnv, serverUrl: string, email: string) {
  const runtimeEnv = { ...env, BETTER_AUTH_URL: serverUrl };

  const session = await createTestUserSession(runtimeEnv, { email, name: email.split('@')[0]! });

  const key = await createAuth(runtimeEnv).api.createApiKey({
    body: {
      name: `${email.split('@')[0]}-key`,
      userId: session.userId,
      permissions: { docket: ['cases:read', 'cases:write', 'mcp:read', 'mcp:write'] },
    },
  });

  return { userId: session.userId, apiKey: key.key };
}

function parseSseFrames(raw: string) {
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];

  for (const frame of raw.split(/\r?\n\r?\n/)) {
    let event = 'message';
    let dataRaw = '';

    for (const line of frame.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
    }

    if (dataRaw) events.push({ event, data: JSON.parse(dataRaw) as Record<string, unknown> });
  }

  return events;
}

describe('4-seat blind panel Workflow and BYOK /api/ai/panel', () => {
  it('reserves 4 ai_eval + 1 workflow_run, creates QUEUED panel_runs, and enqueues Workflow without BYOK secrets', async () => {
    const { sqlite, d1 } = createTestD1();
    const enqueuedParams: Array<Record<string, unknown>> = [];

    const env = baseEnv(d1, {
      AI_API_KEY: 'sk-platform-panel-key',
      PANEL_WORKFLOW: {
        async create(options: { params: Record<string, unknown> }) {
          enqueuedParams.push(options.params);

          return { id: 'wf_panel_1' };
        },
      },
    });

    const serverUrl = await startServer(env);

    const actor = await createActor(env, serverUrl, 'panel-queue@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: {
        authorization: `Bearer ${actor.apiKey}`,
        'x-ai-api-key': 'sk-must-never-enter-workflow',
      },
    });

    const created = await rpc.cases.create({
      title: 'Freight Broker Detention Audit',
      oneLiner: 'Matches carrier bills against warehouse logs to catch detention billing drift.',
      targetPersona: 'Independent freight brokers',
      category: 'logistics',
    });

    const run = await rpc.evaluations.triggerPanel({ caseId: created.id });

    expect(run.status).toBe('QUEUED');
    expect(run.seatsTotal).toBe(4);
    expect(run.seatsCompleted).toBe(0);
    expect(enqueuedParams).toEqual([{ runId: run.id, caseId: created.id, userId: actor.userId }]);
    expect(JSON.stringify(enqueuedParams[0])).not.toContain('sk-must-never-enter-workflow');

    expect(
      (
        sqlite.prepare('SELECT status FROM panel_runs WHERE id = ?').get(run.id) as {
          status: string;
        }
      ).status,
    ).toBe('QUEUED');

    const db = createDb(d1);

    expect(await getDailyBudgetUsed(db, 'ai_eval')).toBe(4);

    expect(await getDailyBudgetUsed(db, 'workflow_run')).toBe(1);
  });

  it('executes synchronous 4-seat heuristic fallback when PANEL_WORKFLOW is unbound or budget < 4', async () => {
    const { sqlite, d1 } = createTestD1();
    const envUnbound = baseEnv(d1, { AI_API_KEY: 'sk-platform-key', PANEL_WORKFLOW: undefined });

    const urlUnbound = await startServer(envUnbound);

    const actorA = await createActor(envUnbound, urlUnbound, 'unbound@example.org');

    const rpcA = createDocketRpcClient({
      baseUrl: urlUnbound,
      headers: { authorization: `Bearer ${actorA.apiKey}` },
    });

    const caseA = await rpcA.cases.create({
      title: 'Unbound Workflow Fallback Case',
      oneLiner: 'Verifies synchronous deterministic 4-seat review when no Workflow is bound.',
      targetPersona: 'Independent builders',
      category: 'devtools',
    });

    const runA = await rpcA.evaluations.triggerPanel({ caseId: caseA.id });

    expect(runA.status).toBe('COMPLETED');
    expect(runA.seatsCompleted).toBe(4);
    expect(runA.consensusVerdict).toBe('NEEDS_EVIDENCE');

    const evalsA = sqlite
      .prepare('SELECT model_id FROM evaluations WHERE panel_run_id = ?')
      .all(runA.id) as Array<{ model_id: string }>;

    expect(evalsA).toHaveLength(4);
    expect(evalsA.every((row) => row.model_id === 'docket-heuristic-v1')).toBe(true);

    const envLow = baseEnv(d1, {
      AI_API_KEY: 'sk-platform-key',
      MAX_DAILY_AI_EVALS: '3',
      PANEL_WORKFLOW: {
        async create() {
          throw new Error('Workflow must not be called when budget < 4');
        },
      },
    });

    const urlLow = await startServer(envLow);

    const actorB = await createActor(envLow, urlLow, 'lowbudget@example.org');

    const rpcB = createDocketRpcClient({
      baseUrl: urlLow,
      headers: { authorization: `Bearer ${actorB.apiKey}` },
    });

    const caseB = await rpcB.cases.create({
      title: 'Low Budget Fallback Case',
      oneLiner: 'Verifies synchronous deterministic 4-seat review when ai_eval budget < 4.',
      targetPersona: 'Independent builders',
      category: 'devtools',
    });

    const runB = await rpcB.evaluations.triggerPanel({ caseId: caseB.id });

    expect(runB.status).toBe('COMPLETED');
    expect(runB.seatsCompleted).toBe(4);

    const evalsB = sqlite
      .prepare('SELECT model_id FROM evaluations WHERE panel_run_id = ?')
      .all(runB.id) as Array<{ model_id: string }>;

    expect(evalsB).toHaveLength(4);
    expect(evalsB.every((row) => row.model_id === 'docket-heuristic-v1')).toBe(true);

    expect(
      (await rpcA.evaluations.listPanelRunsByCase({ caseId: caseA.id })).map((r) => r.id),
    ).toEqual([runA.id]);

    const fetched = await rpcA.evaluations.getPanelRun({ runId: runA.id });

    expect(fetched.evaluations).toHaveLength(4);
    expect(fetched.synthesis?.seatsCompleted).toBe(4);
  });

  it('runs 6 Workflow steps, persists 4 evaluations, marks 1-seat failure PARTIAL without heuristic mixing, and guards transitions', async () => {
    const { sqlite, d1 } = createTestD1();
    const env = baseEnv(d1, { AI_API_KEY: 'sk-platform-panel-key' });

    const serverUrl = await startServer(env);

    const actor = await createActor(env, serverUrl, 'wf-exec@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await rpc.cases.create({
      title: 'Workflow Consensus Verification Case',
      oneLiner: 'Ensures 4-seat synthesis and partial degradation follow strict rules.',
      targetPersona: 'Small SaaS teams',
      category: 'workflow',
    });

    const exhibit = await rpc.exhibits.add({
      caseId: created.id,
      signalType: 'USER_COMPLAINT',
      sourceUrl: 'https://example.com/forum/saas-billing',
      excerptText: 'Teams waste hours reconciling Stripe refunds against invoices every month.',
    });

    sqlite
      .prepare("UPDATE exhibits SET verification_status = 'VERIFIED' WHERE id = ?")
      .run(exhibit.id);

    const stepCalls: Array<{ name: string; retries?: number }> = [];

    const stepRunner = {
      async do<T>(
        name: string,
        options: {
          retries?: {
            limit: number;
            delay: `${number} seconds`;
            backoff: 'constant' | 'linear' | 'exponential';
          };
        },
        fn: () => Promise<T>,
      ) {
        stepCalls.push({ name, retries: options.retries?.limit });

        return fn();
      },
    };

    const partialRunId = 'pnl_partial_test';

    sqlite
      .prepare(
        'INSERT INTO panel_runs (id, case_id, triggered_by, status, seats_completed, seats_total, created_at) VALUES (?, ?, ?, ?, 0, 4, ?)',
      )
      .run(partialRunId, created.id, actor.userId, 'QUEUED', Date.now());

    const partialResult = await executePanelWorkflowSteps(
      env,
      { runId: partialRunId, caseId: created.id, userId: actor.userId } satisfies PanelReviewParams,
      stepRunner,
      {
        modelFactory: makeModelFactory({
          verdicts: {
            INTAKE_TRIAGE: 'FATAL_KILL',
            DISTRIBUTION_RED_TEAM: 'FATAL_KILL',
            MONETIZATION_RED_TEAM: 'VIABLE',
            MOAT_RED_TEAM: 'VIABLE',
          },
          failRoles: ['MOAT_RED_TEAM'],
          exhibitId: exhibit.id,
        }),
      },
    );

    expect(stepCalls).toHaveLength(6);

    expect(stepCalls.filter((c) => c.name.startsWith('seat-')).every((c) => c.retries === 1)).toBe(
      true,
    );

    expect(partialResult.status).toBe('PARTIAL');
    expect(partialResult.seatsCompleted).toBe(3);

    const partialEvals = sqlite
      .prepare('SELECT model_id FROM evaluations WHERE panel_run_id = ?')
      .all(partialRunId) as Array<{ model_id: string }>;

    expect(partialEvals).toHaveLength(3);
    expect(partialEvals.some((row) => row.model_id === 'docket-heuristic-v1')).toBe(false);

    expect(
      (
        sqlite.prepare('SELECT lifecycle_state FROM cases WHERE id = ?').get(created.id) as {
          lifecycle_state: string;
        }
      ).lifecycle_state,
    ).toBe('CHALLENGED');

    const fullRunId = 'pnl_full_kill_test';

    sqlite
      .prepare(
        'INSERT INTO panel_runs (id, case_id, triggered_by, status, seats_completed, seats_total, created_at) VALUES (?, ?, ?, ?, 0, 4, ?)',
      )
      .run(fullRunId, created.id, actor.userId, 'QUEUED', Date.now());

    const fullResult = await executePanelWorkflowSteps(
      env,
      { runId: fullRunId, caseId: created.id, userId: actor.userId },
      stepRunner,
      {
        modelFactory: makeModelFactory({
          verdicts: {
            INTAKE_TRIAGE: 'FATAL_KILL',
            DISTRIBUTION_RED_TEAM: 'FATAL_KILL',
            MONETIZATION_RED_TEAM: 'VIABLE',
            MOAT_RED_TEAM: 'VIABLE',
          },
          exhibitId: exhibit.id,
        }),
      },
    );

    expect(fullResult.status).toBe('COMPLETED');
    expect(fullResult.consensusVerdict).toBe('FATAL_KILL');

    expect(
      (
        sqlite.prepare('SELECT lifecycle_state FROM cases WHERE id = ?').get(created.id) as {
          lifecycle_state: string;
        }
      ).lifecycle_state,
    ).toBe('DISMISSED');
  });

  it('streams BYOK POST /api/ai/panel in memory via Promise.allSettled, persists atomically, never calls PANEL_WORKFLOW, and transitions once', async () => {
    const { sqlite, d1 } = createTestD1();
    let workflowCalls = 0;

    const env = baseEnv(d1, {
      AI_API_KEY: undefined,
      PANEL_WORKFLOW: {
        async create() {
          workflowCalls += 1;

          return { id: 'should_not_run' };
        },
      },
    });

    const serverUrl = await startServer(
      env,
      makeModelFactory({
        verdicts: {
          INTAKE_TRIAGE: 'VIABLE',
          DISTRIBUTION_RED_TEAM: 'VIABLE',
          MONETIZATION_RED_TEAM: 'VIABLE',
          MOAT_RED_TEAM: 'NEEDS_EVIDENCE',
        },
        composites: {
          INTAKE_TRIAGE: 78,
          DISTRIBUTION_RED_TEAM: 75,
          MONETIZATION_RED_TEAM: 74,
          MOAT_RED_TEAM: 68,
        },
        exhibitId: 'exh_byok_01',
      }),
    );

    const actor = await createActor(env, serverUrl, 'byok-panel@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await rpc.cases.create({
      title: 'BYOK Parallel Blind Panel Case',
      oneLiner: 'Streams 4 independent seats directly in request memory with BYOK key.',
      targetPersona: 'Independent software teams',
      category: 'devtools',
    });

    sqlite
      .prepare(
        "INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at) VALUES (?, ?, ?, 'USER_COMPLAINT', 'https://example.com/byok', 'Verified BYOK pain quote.', 'abc', 'VERIFIED', ?, ?)",
      )
      .run('exh_byok_01', created.id, actor.userId, Date.now(), Date.now());

    const missingKeyRes = await fetch(`${serverUrl}/api/ai/panel`, {
      method: 'POST',
      headers: { authorization: `Bearer ${actor.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ caseId: created.id }),
    });

    expect(missingKeyRes.status).toBe(400);

    const byokSecret = 'sk-byok-ultra-secret-9988';

    const response = await fetch(`${serverUrl}/api/ai/panel`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${actor.apiKey}`,
        'content-type': 'application/json',
        'x-ai-api-key': byokSecret,
        'x-ai-provider': 'openai',
        'x-ai-model': 'gpt-5.4-mini',
      },
      body: JSON.stringify({ caseId: created.id }),
    });

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');

    const rawBody = await response.text();

    expect(rawBody).not.toContain(byokSecret);

    const events = parseSseFrames(rawBody);

    expect(events.filter((e) => e.event === 'seat-started')).toHaveLength(4);
    expect(events.filter((e) => e.event === 'seat-completed')).toHaveLength(4);

    const synthesizedEvent = events.find((e) => e.event === 'panel-synthesized');

    expect(synthesizedEvent?.data.status).toBe('COMPLETED');
    expect(synthesizedEvent?.data.consensusVerdict).toBe('VIABLE');
    expect(workflowCalls).toBe(0);

    const runId = String(synthesizedEvent?.data.runId);

    expect(
      sqlite
        .prepare('SELECT status, consensus_verdict, seats_completed FROM panel_runs WHERE id = ?')
        .get(runId),
    ).toEqual({
      status: 'COMPLETED',
      consensus_verdict: 'VIABLE',
      seats_completed: 4,
    });

    const persistedEvals = sqlite
      .prepare('SELECT panel_role, model_id, summary FROM evaluations WHERE panel_run_id = ?')
      .all(runId);

    expect(persistedEvals).toHaveLength(4);
    expect(JSON.stringify(persistedEvals)).not.toContain(byokSecret);

    expect(
      (
        sqlite.prepare('SELECT lifecycle_state FROM cases WHERE id = ?').get(created.id) as {
          lifecycle_state: string;
        }
      ).lifecycle_state,
    ).toBe('VIABLE');
  });

  it('blocks VIABLE promotion when external persisted evaluation has open CRITICAL kill criteria', async () => {
    const { sqlite, d1 } = createTestD1();
    const env = baseEnv(d1, { AI_API_KEY: 'sk-platform-panel-key' });

    const serverUrl = await startServer(env);

    const actor = await createActor(env, serverUrl, 'ext-crit@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await rpc.cases.create({
      title: 'External Critical Kill Criterion Case',
      oneLiner:
        'Blocks VIABLE promotion if a persisted evaluation keeps a critical kill criterion open.',
      targetPersona: 'Small engineering teams',
      category: 'devtools',
    });

    sqlite
      .prepare(
        "INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at) VALUES (?, ?, ?, 'USER_COMPLAINT', 'https://example.com/ext', 'Verified pain quote.', 'abc', 'VERIFIED', ?, ?)",
      )
      .run('exh_ext_01', created.id, actor.userId, Date.now(), Date.now());

    const priorKillJson = JSON.stringify([
      {
        code: 'EXTERNAL_CRITICAL',
        severity: 'CRITICAL',
        statement: 'Open blocker.',
        status: 'OPEN',
      },
    ]);

    sqlite
      .prepare(
        "INSERT INTO evaluations (id, case_id, panel_role, model_id, verdict, scores_json, kill_criteria_json, evidence_ledger_json, summary, openui_spec, created_at) VALUES (?, ?, 'MOAT_RED_TEAM', 'm1', 'CHALLENGED', '{\"evidenceStrength\":50,\"marketSignal\":50,\"executionMoat\":50,\"survivalRisk\":50,\"composite\":50}', ?, '[]', 'Prior critical.', '{}', ?)",
      )
      .run('evl_ext_crit', created.id, priorKillJson, Date.now());

    sqlite.prepare("UPDATE cases SET lifecycle_state = 'EXAMINING' WHERE id = ?").run(created.id);

    const runId = 'pnl_ext_guard';

    sqlite
      .prepare(
        'INSERT INTO panel_runs (id, case_id, triggered_by, status, seats_completed, seats_total, created_at) VALUES (?, ?, ?, ?, 0, 4, ?)',
      )
      .run(runId, created.id, actor.userId, 'QUEUED', Date.now());

    const result = await finalizePanelRun(createDb(d1), {
      runId,
      caseId: created.id,
      currentState: 'EXAMINING',
      seats: (
        [
          'INTAKE_TRIAGE',
          'DISTRIBUTION_RED_TEAM',
          'MONETIZATION_RED_TEAM',
          'MOAT_RED_TEAM',
        ] as const
      ).map((role) => ({
        panelRole: role,
        verdict: 'VIABLE' as const,
        summary: 'Looks viable.',
        scores: {
          evidenceStrength: 75,
          marketSignal: 75,
          executionMoat: 75,
          survivalRisk: 25,
          composite: 75,
        },
        killCriteria: [],
        evidenceLedger: [],
      })),
      evaluationIds: [],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.lifecycleState).toBe('CHALLENGED');

    expect(result.consensusVerdict).toBe('NEEDS_EVIDENCE');

    expect(
      result.synthesis.consensusPoints.some((point) =>
        point.toLowerCase().includes('no open critical blockers'),
      ),
    ).toBe(false);

    expect(
      result.synthesis.dissentPoints.some(
        (point) => point.topic === 'Persisted critical kill criteria',
      ),
    ).toBe(true);

    const runRow = sqlite
      .prepare('SELECT consensus_verdict FROM panel_runs WHERE id = ?')
      .get(runId) as { consensus_verdict: string };

    expect(runRow.consensus_verdict).toBe('NEEDS_EVIDENCE');

    expect(
      (
        sqlite.prepare('SELECT lifecycle_state FROM cases WHERE id = ?').get(created.id) as {
          lifecycle_state: string;
        }
      ).lifecycle_state,
    ).toBe('CHALLENGED');
  });

  it('falls back cleanly to heuristic review when only one AI tier key is configured', async () => {
    const { sqlite, d1 } = createTestD1();

    let workflowCalls = 0;

    const env = baseEnv(d1, {
      AI_API_KEY: undefined,
      AI_FAST_API_KEY: 'sk-fast-only-key',
      AI_PANEL_API_KEY: undefined,
      PANEL_WORKFLOW: {
        async create() {
          workflowCalls += 1;

          return { id: 'should_not_run' };
        },
      },
    });

    const serverUrl = await startServer(env);

    const actor = await createActor(env, serverUrl, 'one-tier@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await rpc.cases.create({
      title: 'Single Tier Key Fallback Case',
      oneLiner:
        'Ensures missing panel tier key triggers deterministic fallback without quota burn.',
      targetPersona: 'Independent builders',
      category: 'devtools',
    });

    const run = await rpc.evaluations.triggerPanel({ caseId: created.id });

    expect(run.status).toBe('COMPLETED');
    expect(run.seatsCompleted).toBe(4);
    expect(workflowCalls).toBe(0);

    const evals = sqlite
      .prepare('SELECT model_id FROM evaluations WHERE panel_run_id = ?')
      .all(run.id) as Array<{ model_id: string }>;

    expect(evals).toHaveLength(4);
    expect(evals.every((row) => row.model_id === 'docket-heuristic-v1')).toBe(true);

    const db = createDb(d1);

    expect(await getDailyBudgetUsed(db, 'ai_eval')).toBe(0);

    expect(await getDailyBudgetUsed(db, 'workflow_run')).toBe(0);
  });

  it('returns the live database lifecycleState when the optimistic-CAS update loses a race', async () => {
    const { sqlite, d1 } = createTestD1();

    const env = baseEnv(d1, { AI_API_KEY: 'sk-platform-panel-key' });

    const serverUrl = await startServer(env);

    const actor = await createActor(env, serverUrl, 'cas-loss@example.org');

    const rpc = createDocketRpcClient({
      baseUrl: serverUrl,
      headers: { authorization: `Bearer ${actor.apiKey}` },
    });

    const created = await rpc.cases.create({
      title: 'Concurrent Dismissal CAS Case',
      oneLiner: 'Ensures finalizePanelRun reports live state if a concurrent transition won.',
      targetPersona: 'Small engineering teams',
      category: 'devtools',
    });

    sqlite
      .prepare(
        "INSERT INTO exhibits (id, case_id, author_id, signal_type, source_url, excerpt_text, snapshot_sha256, verification_status, captured_at, created_at) VALUES (?, ?, ?, 'USER_COMPLAINT', 'https://example.com/cas', 'Verified pain quote.', 'abc', 'VERIFIED', ?, ?)",
      )
      .run('exh_cas_01', created.id, actor.userId, Date.now(), Date.now());

    sqlite.prepare("UPDATE cases SET lifecycle_state = 'DISMISSED' WHERE id = ?").run(created.id);

    const runId = 'pnl_cas_lost';

    sqlite
      .prepare(
        'INSERT INTO panel_runs (id, case_id, triggered_by, status, seats_completed, seats_total, created_at) VALUES (?, ?, ?, ?, 0, 4, ?)',
      )
      .run(runId, created.id, actor.userId, 'QUEUED', Date.now());

    const result = await finalizePanelRun(createDb(d1), {
      runId,
      caseId: created.id,
      currentState: 'EXAMINING',
      seats: (
        [
          'INTAKE_TRIAGE',
          'DISTRIBUTION_RED_TEAM',
          'MONETIZATION_RED_TEAM',
          'MOAT_RED_TEAM',
        ] as const
      ).map((role) => ({
        panelRole: role,
        verdict: 'VIABLE' as const,
        summary: 'Looks viable.',
        scores: {
          evidenceStrength: 75,
          marketSignal: 75,
          executionMoat: 75,
          survivalRisk: 25,
          composite: 75,
        },
        killCriteria: [],
        evidenceLedger: [],
      })),
      evaluationIds: [],
      verifiedExhibitCount: 1,
      openCriticalEvidenceChallenges: 0,
    });

    expect(result.lifecycleState).toBe('DISMISSED');

    expect(
      (
        sqlite.prepare('SELECT lifecycle_state FROM cases WHERE id = ?').get(created.id) as {
          lifecycle_state: string;
        }
      ).lifecycle_state,
    ).toBe('DISMISSED');
  });
});
