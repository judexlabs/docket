import type { ExecutionContext } from '@cloudflare/workers-types';
import {
  ChallengeBasisSchema,
  ChallengeSeveritySchema,
  ChallengeStatusSchema,
  PanelRoleSchema,
  SignalTypeSchema,
  VerificationStatusSchema,
} from '@judexlabs/docket-protocol';
import { desc, eq } from 'drizzle-orm';
import { createUIMessageStream, createUIMessageStreamResponse } from 'ai';
import { z } from 'zod';
import { createDb } from '../../db/index.ts';
import { cases, challenges, evaluations, exhibits } from '../../db/schema.ts';
import { resolveAuthActorDetailed } from '../auth-context.ts';
import type { DocketEnv } from '../env.ts';
import { assertCaseReadable } from '../orpc/case-visibility.ts';
import { streamStructuredEvaluation } from './evaluate.ts';
import type {
  HeuristicCaseInput,
  HeuristicChallengeInput,
  HeuristicExhibitInput,
} from './heuristic.ts';
import { prepareAiExecution } from './preflight.ts';
import type { ResolvedAiModel } from './provider.ts';
import type { AiTier, ByokOptions } from './rubrics.ts';

const MAX_BODY_BYTES = 32 * 1024;

const DraftExhibitSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  signalType: SignalTypeSchema,
  sourceUrl: z.string().min(1).max(2048),
  excerptText: z.string().min(1).max(4000),
  verificationStatus: VerificationStatusSchema.default('PENDING'),
});

const EvaluateRequestSchema = z.object({
  mode: z.enum(['evaluate', 'draft', 'copilot']).default('evaluate'),
  caseId: z.string().min(1).max(120).optional(),
  panelRole: PanelRoleSchema.default('INTAKE_TRIAGE'),
  prompt: z.string().max(4000).optional(),
  draft: z
    .object({
      title: z.string().min(1).max(200),
      oneLiner: z.string().min(1).max(400),
      targetPersona: z.string().max(160).optional(),
      category: z.string().max(64).optional(),
      bodyText: z.string().max(8000).optional(),
      exhibits: z.array(DraftExhibitSchema).max(20).optional(),
    })
    .optional(),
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

function chunkText(text: string, size = 120) {
  const chunks: string[] = [];

  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }

  return chunks.length > 0 ? chunks : [''];
}

export async function handleAiEvaluateRequest(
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

  const parsedInput = EvaluateRequestSchema.safeParse(parsedJson);

  if (!parsedInput.success) {
    return Response.json({ message: 'Invalid evaluation request payload.' }, { status: 400 });
  }

  const input = parsedInput.data;

  const requiredScope = input.mode === 'evaluate' ? 'cases:write' : 'cases:read';

  if (actor.via === 'api_key' && !actor.scopes.includes(requiredScope)) {
    return Response.json(
      { message: `API key is missing required scope: ${requiredScope}.` },
      { status: 403 },
    );
  }

  const db = createDb(env.DB);

  let caseData: HeuristicCaseInput;

  let caseExhibits: HeuristicExhibitInput[];

  let caseChallenges: HeuristicChallengeInput[] = [];

  let latestEvaluationSummary: string | undefined;

  if (input.caseId) {
    try {
      await assertCaseReadable(db, input.caseId, actor);
    } catch {
      return Response.json({ message: 'Case not found.' }, { status: 404 });
    }

    const [row] = await db
      .select({
        id: cases.id,
        title: cases.title,
        oneLiner: cases.oneLiner,
        targetPersona: cases.targetPersona,
        category: cases.category,
        bodyText: cases.bodyText,
      })
      .from(cases)
      .where(eq(cases.id, input.caseId))
      .limit(1);

    if (!row) {
      return Response.json({ message: 'Case not found.' }, { status: 404 });
    }

    const exhibitRows = await db
      .select({
        id: exhibits.id,
        signalType: exhibits.signalType,
        sourceUrl: exhibits.sourceUrl,
        excerptText: exhibits.excerptText,
        verificationStatus: exhibits.verificationStatus,
      })
      .from(exhibits)
      .where(eq(exhibits.caseId, input.caseId));

    const challengeRows = await db
      .select({
        id: challenges.id,
        basis: challenges.basis,
        riskCode: challenges.riskCode,
        severity: challenges.severity,
        rationale: challenges.rationale,
        status: challenges.status,
      })
      .from(challenges)
      .where(eq(challenges.caseId, input.caseId));

    caseData = row;

    caseExhibits = exhibitRows.map((exhibit) => ({
      id: exhibit.id,
      signalType: SignalTypeSchema.parse(exhibit.signalType),
      sourceUrl: exhibit.sourceUrl,
      excerptText: exhibit.excerptText,
      verificationStatus: VerificationStatusSchema.parse(exhibit.verificationStatus),
    }));

    caseChallenges = challengeRows.map((challenge) => ({
      id: challenge.id,
      basis: ChallengeBasisSchema.parse(challenge.basis),
      riskCode: challenge.riskCode,
      severity: ChallengeSeveritySchema.parse(challenge.severity),
      rationale: challenge.rationale,
      status: ChallengeStatusSchema.parse(challenge.status),
    }));

    if (input.mode === 'copilot') {
      const [latestEval] = await db
        .select({ summary: evaluations.summary })
        .from(evaluations)
        .where(eq(evaluations.caseId, input.caseId))
        .orderBy(desc(evaluations.createdAt))
        .limit(1);

      latestEvaluationSummary = latestEval?.summary;
    }
  } else if (input.draft) {
    caseData = {
      title: input.draft.title,
      oneLiner: input.draft.oneLiner,
      targetPersona: input.draft.targetPersona,
      category: input.draft.category,
      bodyText: input.draft.bodyText,
    };

    caseExhibits = input.draft.exhibits ?? [];
  } else {
    return Response.json({ message: 'Either caseId or draft must be provided.' }, { status: 400 });
  }

  const byokApiKey = request.headers.get('x-ai-api-key');

  const byokProvider = request.headers.get('x-ai-provider');

  const byokModel = request.headers.get('x-ai-model');

  const prepared = await prepareAiExecution({
    mode: input.mode,
    panelRole: input.panelRole,
    env,
    db,
    userId: actor.user.id,
    byokApiKey,
    byokProvider,
    byokModel,
    modelFactory: opts?.modelFactory,
  });

  if (prepared.kind === 'fallback' && prepared.degradedReason === 'INVALID_BYOK') {
    return Response.json({ message: 'Invalid BYOK provider or model header.' }, { status: 400 });
  }

  const stream = createUIMessageStream({
    execute: async ({ writer }) => {
      const textId = 'docket-ai-text';

      let textStarted = false;

      writer.write({ type: 'start' });

      const result = await streamStructuredEvaluation(
        {
          mode: input.mode,
          panelRole: input.panelRole,
          caseData,
          exhibits: caseExhibits,
          challenges: caseChallenges,
          latestEvaluationSummary,
          prompt: input.prompt,
          env,
          db,
          userId: actor.user.id,
          byokApiKey,
          byokProvider,
          byokModel,
          prepared,
          modelFactory: opts?.modelFactory,
        },
        {
          onPartial: (partial) => {
            writer.write({
              type: 'data-docket-partial',
              id: 'partial-1',
              data: { mode: input.mode, partial },
            });
          },
          onTextDelta: (delta) => {
            if (!textStarted) {
              writer.write({ type: 'text-start', id: textId });

              textStarted = true;
            }

            writer.write({ type: 'text-delta', id: textId, delta });
          },
        },
      );

      writer.write({
        type: 'data-docket-evaluation',
        id: 'eval-1',
        data: {
          mode: result.mode,
          modelId: result.modelId,
          degraded: result.degraded,
          degradedReason: result.degradedReason,
          apiKeySource: result.apiKeySource,
          evaluation: result.evaluation,
          draftCritique: result.draftCritique ?? null,
          nextExperiment: result.nextExperiment,
          openuiSpec: result.openuiSpec,
        },
      });

      if (!textStarted) {
        writer.write({ type: 'text-start', id: textId });

        for (const delta of chunkText(result.assistantText)) {
          writer.write({ type: 'text-delta', id: textId, delta });
        }
      } else if (result.mode === 'copilot' && result.degraded) {
        const fallbackNotice = `\n\n---\n\n[Fallback: ${result.degradedReason ?? 'PROVIDER_ERROR'}]\n\n${result.assistantText}`;

        for (const delta of chunkText(fallbackNotice)) {
          writer.write({ type: 'text-delta', id: textId, delta });
        }
      }

      writer.write({ type: 'text-end', id: textId });

      writer.write({ type: 'finish', finishReason: 'stop' });
    },
  });

  const headers: Record<string, string> = {
    'cache-control': 'no-store',
    'x-docket-model-id':
      prepared.kind === 'model' ? prepared.resolvedModel.modelId : 'docket-heuristic-v1',
  };

  if (prepared.kind === 'fallback') {
    headers['x-docket-degraded-reason'] = prepared.degradedReason;
  }

  return createUIMessageStreamResponse({
    status: 200,
    headers,
    stream,
  });
}
