import type { ExecutionContext } from '@cloudflare/workers-types';
import type { EvaluationOutput } from '@judexlabs/docket-protocol';
import { z } from 'zod';
import { createDb } from '../../db/index.ts';
import { resolveAuthActorDetailed } from '../auth-context.ts';
import { type DocketEnv, isFlagEnabled } from '../env.ts';
import { assertCaseReadable } from '../orpc/case-visibility.ts';
import {
  PANEL_SEAT_ROLES,
  buildEvaluationRow,
  finalizePanelRun,
  loadPanelCaseSnapshot,
} from '../panel/snapshot.ts';
import { consumeRateLimit } from '../rate-limit.ts';
import { runStructuredEvaluation } from './evaluate.ts';
import {
  type ResolvedAiModel,
  createAiLanguageModel,
  normalizeByokKey,
  redactSecret,
  resolveAiProviderConfig,
} from './provider.ts';
import { type AiTier, type ByokOptions, resolveAiTier } from './rubrics.ts';

const MAX_BODY_BYTES = 32 * 1024;

const PanelRequestSchema = z.object({
  caseId: z.string().min(1).max(120),
});

function hasExplicitApiKeyHeader(request: Request) {
  if (request.headers.get('x-api-key') !== null) {
    return true;
  }

  const authHeader = request.headers.get('authorization')?.trim() ?? '';

  return /^Bearer\s+dk_\S+$/i.test(authHeader);
}

function isSameOriginRequest(request: Request) {
  const originHeader = request.headers.get('origin')?.trim();

  if (!originHeader) {
    return false;
  }

  try {
    return new URL(originHeader).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

async function readBoundedText(request: Request, maxBytes: number) {
  const contentLengthHeader = request.headers.get('content-length');

  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);

    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false as const };
    }
  }

  if (!request.body) {
    return { ok: true as const, text: '' };
  }

  const reader = request.body.getReader();

  const chunks: Uint8Array[] = [];

  let total = 0;

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    total += value.byteLength;

    if (total > maxBytes) {
      await reader.cancel();

      return { ok: false as const };
    }

    chunks.push(value);
  }

  const merged = new Uint8Array(total);

  let offset = 0;

  for (const chunk of chunks) {
    merged.set(chunk, offset);

    offset += chunk.byteLength;
  }

  return { ok: true as const, text: new TextDecoder().decode(merged) };
}

function formatSseEvent(event: string, data: Record<string, unknown>) {
  return `event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`;
}

export async function handleAiPanelRequest(
  request: Request,
  env: DocketEnv,
  ctx?: ExecutionContext,
  opts?: {
    modelFactory?: (
      env: DocketEnv,
      byok?: ByokOptions | string | null,
      tier?: AiTier,
    ) => ResolvedAiModel | null;
  },
) {
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ message: 'Method Not Allowed. Use POST.' }), {
      status: 405,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        allow: 'POST',
      },
    });
  }

  const hasCookie = Boolean(request.headers.get('cookie')?.trim());

  if (hasCookie && !hasExplicitApiKeyHeader(request) && !isSameOriginRequest(request)) {
    return Response.json(
      { message: 'Cross-origin cookie-authenticated AI requests are rejected.' },
      { status: 403 },
    );
  }

  const authResult = await resolveAuthActorDetailed(request, env, ctx);

  if (authResult.banned) {
    return Response.json({ message: 'Account is banned.' }, { status: 403 });
  }

  const { actor } = authResult;

  if (!actor) {
    return Response.json({ message: 'Authentication required for AI execution.' }, { status: 401 });
  }

  if (actor.via === 'api_key' && !actor.scopes.includes('cases:write')) {
    return Response.json(
      { message: 'API key is missing required scope: cases:write.' },
      { status: 403 },
    );
  }

  if (!isFlagEnabled(env.ENABLE_AI_EVALUATIONS, true)) {
    return Response.json({ message: 'AI evaluations are currently disabled.' }, { status: 503 });
  }

  const normalizedByok = normalizeByokKey(request.headers.get('x-ai-api-key'));

  if (!normalizedByok) {
    return Response.json(
      { message: 'BYOK API key (x-ai-api-key) is required for /api/ai/panel.' },
      { status: 400 },
    );
  }

  const byokOptions: ByokOptions = {
    apiKey: normalizedByok,
    provider: request.headers.get('x-ai-provider'),
    model: request.headers.get('x-ai-model'),
  };

  const providerCheck = resolveAiProviderConfig(env, byokOptions, 'panel');

  if (!providerCheck.enabled) {
    return Response.json({ message: 'Invalid BYOK provider or model header.' }, { status: 400 });
  }

  const bodyResult = await readBoundedText(request, MAX_BODY_BYTES);

  if (!bodyResult.ok) {
    return Response.json({ message: 'Request body exceeds 32 KB limit.' }, { status: 413 });
  }

  let parsedJson: unknown;

  try {
    parsedJson = JSON.parse(bodyResult.text);
  } catch {
    return Response.json({ message: 'Invalid JSON request body.' }, { status: 400 });
  }

  const parsedInput = PanelRequestSchema.safeParse(parsedJson);

  if (!parsedInput.success) {
    return Response.json({ message: 'Invalid panel request payload.' }, { status: 400 });
  }

  const db = createDb(env.DB);

  try {
    await assertCaseReadable(db, parsedInput.data.caseId, actor);
  } catch {
    return Response.json({ message: 'Case not found.' }, { status: 404 });
  }

  const snapshot = await loadPanelCaseSnapshot(db, parsedInput.data.caseId);

  if (!snapshot) {
    return Response.json({ message: 'Case not found.' }, { status: 404 });
  }

  const rateLimit = await consumeRateLimit(db, {
    userId: actor.user.id,
    action: 'eval:persist',
    limit: 20,
    windowSeconds: 86_400,
  });

  if (!rateLimit.allowed) {
    return Response.json(
      { message: 'Daily evaluation persistence limit reached.', resetAt: rateLimit.resetAt },
      { status: 429 },
    );
  }

  const runId = `pnl_${crypto.randomUUID()}`;

  const createdAt = Date.now();

  const secretsToRedact = [
    normalizedByok,
    env.AI_API_KEY,
    env.AI_FAST_API_KEY,
    env.AI_PANEL_API_KEY,
  ];

  const factory = opts?.modelFactory ?? createAiLanguageModel;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: string, data: Record<string, unknown>) => {
        try {
          controller.enqueue(encoder.encode(formatSseEvent(event, data)));
        } catch {
          return;
        }
      };

      const settled = await Promise.allSettled(
        PANEL_SEAT_ROLES.map(async (role) => {
          const tier = resolveAiTier('evaluate', role);

          emit('seat-started', {
            runId,
            caseId: parsedInput.data.caseId,
            panelRole: role,
            tier,
          });

          const resolvedModel = factory(env, byokOptions, tier);

          if (!resolvedModel) {
            throw new Error(`Model unavailable for seat ${role}.`);
          }

          const result = await runStructuredEvaluation({
            mode: 'evaluate',
            panelRole: role,
            caseData: snapshot.caseData,
            exhibits: snapshot.exhibits,
            challenges: snapshot.challenges,
            env,
            db,
            userId: actor.user.id,
            byokApiKey: byokOptions.apiKey,
            byokProvider: byokOptions.provider,
            byokModel: byokOptions.model,
            prepared: {
              kind: 'model',
              resolvedModel,
              tier,
              secretsToRedact,
            },
            modelFactory: opts?.modelFactory,
            onWarning: () => undefined,
          });

          if (result.degraded || !result.evaluation || !result.openuiSpec) {
            throw new Error(
              `Seat ${role} evaluation failed: ${result.degradedReason ?? 'PROVIDER_ERROR'}.`,
            );
          }

          const evaluationId = `evl_${runId}_${role.toLowerCase()}`;

          emit('seat-completed', {
            runId,
            panelRole: role,
            status: 'completed',
            evaluationId,
            modelId: result.modelId,
            verdict: result.evaluation.verdict,
            scores: result.evaluation.scores,
            summary: result.evaluation.summary,
          });

          return {
            row: buildEvaluationRow({
              id: evaluationId,
              caseId: parsedInput.data.caseId,
              panelRunId: runId,
              result,
              createdAt,
            }),
            output: result.evaluation,
          };
        }),
      );

      const evalRows: Array<ReturnType<typeof buildEvaluationRow>> = [];

      const seatOutputs: EvaluationOutput[] = [];

      const seatErrors: string[] = [];

      settled.forEach((outcome, index) => {
        const role = PANEL_SEAT_ROLES[index];

        if (!role) {
          return;
        }

        if (outcome.status === 'fulfilled') {
          evalRows.push(outcome.value.row);

          seatOutputs.push(outcome.value.output);
        } else {
          const raw =
            outcome.reason instanceof Error ? outcome.reason.message : 'Seat execution failed.';

          const safeError = redactSecret(raw, secretsToRedact).slice(0, 180);

          seatErrors.push(`${role}: ${safeError}`);

          emit('seat-completed', {
            runId,
            panelRole: role,
            status: 'failed',
            error: safeError,
          });
        }
      });

      const finalized = await finalizePanelRun(db, {
        runId,
        caseId: parsedInput.data.caseId,
        currentState: snapshot.lifecycleState,
        seats: seatOutputs,
        evaluationIds: evalRows.map((row) => row.id),
        verifiedExhibitCount: snapshot.verifiedExhibitCount,
        openCriticalEvidenceChallenges: snapshot.openCriticalEvidenceChallenges,
        errorMessage: seatErrors.length > 0 ? seatErrors.join('; ') : null,
        nowMs: Date.now(),
        atomicInsert: {
          triggeredBy: actor.user.id,
          createdAt,
          rows: evalRows,
        },
      });

      emit('panel-synthesized', {
        runId,
        caseId: parsedInput.data.caseId,
        status: finalized.status,
        consensusVerdict: finalized.consensusVerdict,
        seatsCompleted: finalized.synthesis.seatsCompleted,
        seatsTotal: finalized.synthesis.seatsTotal,
        evaluationIds: evalRows.map((row) => row.id),
        synthesis: finalized.synthesis,
        lifecycleState: finalized.lifecycleState,
      });

      try {
        controller.close();
      } catch {
        return;
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}
