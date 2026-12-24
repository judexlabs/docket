import {
  type EvaluationOutput,
  EvaluationOutputSchema,
  type PanelRole,
} from '@judexlabs/docket-protocol';
import { Output, streamText } from 'ai';
import type { DocketDb } from '../../db/index.ts';
import {
  type DraftCritiqueOutput,
  DraftCritiqueOutputSchema,
  NextExperimentSchema,
  compileDraftCritiqueToOpenUI,
} from '../../lib/draft-critique.ts';
import { type DocketOpenUISpec, compileEvaluationToOpenUI } from '../../lib/openui-spec.ts';
import type { DocketEnv } from '../env.ts';
import {
  type HeuristicCaseInput,
  type HeuristicChallengeInput,
  type HeuristicExhibitInput,
  buildHeuristicDraftCritique,
  buildHeuristicEvaluation,
  buildHeuristicNarrative,
} from './heuristic.ts';
import { type AiExecutionPlan, DEFAULT_AI_LIMITS, prepareAiExecution } from './preflight.ts';
import {
  buildSpotlitPrompt,
  buildSystemInstructions,
  createChunkedSecretRedactor,
  groundEvidenceLedger,
  redactUnknownDeep,
  sanitizePromptInputs,
} from './prompt-guard.ts';
import { type ResolvedAiModel, redactSecret } from './provider.ts';
import type { AiTier, ByokOptions } from './rubrics.ts';

export const AI_LIMITS = DEFAULT_AI_LIMITS;

export type EvaluationDegradedReason =
  | 'DISABLED'
  | 'NO_API_KEY'
  | 'DAILY_BUDGET_EXHAUSTED'
  | 'USER_DAILY_LIMIT'
  | 'PROVIDER_ERROR';

export interface EvaluationResult {
  mode: 'evaluate' | 'draft' | 'copilot';
  modelId: string;
  degraded: boolean;
  degradedReason: EvaluationDegradedReason | null;
  apiKeySource: 'platform' | 'byok' | 'none';
  evaluation: EvaluationOutput | null;
  draftCritique?: DraftCritiqueOutput | null;
  assistantText: string;
  nextExperiment: {
    title: string;
    hypothesis: string;
    successMetric: string;
    falsificationThreshold: string;
  } | null;
  openuiSpec: DocketOpenUISpec | null;
}

export interface RunStructuredEvaluationInput {
  mode: 'evaluate' | 'draft' | 'copilot';
  panelRole?: PanelRole;
  caseData: HeuristicCaseInput;
  exhibits: ReadonlyArray<HeuristicExhibitInput>;
  challenges?: ReadonlyArray<HeuristicChallengeInput>;
  prompt?: string;
  latestEvaluationSummary?: string;
  env: DocketEnv;
  db: DocketDb;
  userId?: string;
  byokApiKey?: string | null;
  byokProvider?: string | null;
  byokModel?: string | null;
  prepared?: AiExecutionPlan;
  modelFactory?: (
    env: DocketEnv,
    byok?: ByokOptions | string | null,
    tier?: AiTier,
  ) => ResolvedAiModel | null;
  onWarning?: (message: string) => void;
}

const FullEvalPayloadSchema = EvaluationOutputSchema.extend({
  nextExperiment: NextExperimentSchema,
});

function redactNextExperiment(
  nextExperiment: DraftCritiqueOutput['nextExperiment'],
  secrets: ReadonlyArray<string | null | undefined>,
) {
  return {
    title: redactSecret(nextExperiment.title, secrets),
    hypothesis: redactSecret(nextExperiment.hypothesis, secrets),
    successMetric: redactSecret(nextExperiment.successMetric, secrets),
    falsificationThreshold: redactSecret(nextExperiment.falsificationThreshold, secrets),
  };
}

function makeHeuristicResult(input: {
  mode: 'evaluate' | 'draft' | 'copilot';
  panelRole: PanelRole;
  caseData: HeuristicCaseInput;
  exhibits: ReadonlyArray<HeuristicExhibitInput>;
  challenges: ReadonlyArray<HeuristicChallengeInput>;
  prompt?: string;
  degradedReason: EvaluationDegradedReason;
}) {
  const modelId = 'docket-heuristic-v1';

  if (input.mode === 'draft') {
    const draftCritique = buildHeuristicDraftCritique({
      caseData: input.caseData,
      exhibits: input.exhibits,
      challenges: input.challenges,
    });

    const openuiSpec = compileDraftCritiqueToOpenUI({
      critique: draftCritique,
      modelId,
      degradedReason: input.degradedReason,
    });

    return {
      mode: 'draft',
      modelId,
      degraded: true,
      degradedReason: input.degradedReason,
      apiKeySource: 'none',
      evaluation: null,
      draftCritique,
      assistantText: draftCritique.summary,
      nextExperiment: draftCritique.nextExperiment,
      openuiSpec,
    } satisfies EvaluationResult;
  }

  const { evaluation, nextExperiment } = buildHeuristicEvaluation({
    panelRole: input.panelRole,
    caseData: input.caseData,
    exhibits: input.exhibits,
    challenges: input.challenges,
  });

  const assistantText = buildHeuristicNarrative({
    mode: input.mode,
    caseData: input.caseData,
    evaluation,
    nextExperiment,
    prompt: input.prompt,
  });

  if (input.mode === 'copilot') {
    return {
      mode: 'copilot',
      modelId,
      degraded: true,
      degradedReason: input.degradedReason,
      apiKeySource: 'none',
      evaluation: null,
      draftCritique: null,
      assistantText,
      nextExperiment,
      openuiSpec: null,
    } satisfies EvaluationResult;
  }

  const openuiSpec = compileEvaluationToOpenUI({
    panelRole: input.panelRole,
    verdict: evaluation.verdict,
    summary: evaluation.summary,
    scores: evaluation.scores,
    killCriteria: evaluation.killCriteria,
    evidenceLedger: evaluation.evidenceLedger,
    exhibits: input.exhibits,
    nextExperiment,
    modelId,
    degradedReason: input.degradedReason,
  });

  return {
    mode: 'evaluate',
    modelId,
    degraded: true,
    degradedReason: input.degradedReason,
    apiKeySource: 'none',
    evaluation,
    draftCritique: null,
    assistantText,
    nextExperiment,
    openuiSpec,
  } satisfies EvaluationResult;
}

export async function streamStructuredEvaluation(
  input: RunStructuredEvaluationInput,
  callbacks: {
    onTextDelta?: (delta: string) => void;
    onPartial?: (partial: unknown) => void;
  } = {},
) {
  const panelRole = input.panelRole ?? 'INTAKE_TRIAGE';

  const sanitized = sanitizePromptInputs(input);

  const fallback = (degradedReason: EvaluationDegradedReason) =>
    makeHeuristicResult({
      mode: input.mode,
      panelRole,
      caseData: sanitized.caseData,
      exhibits: sanitized.exhibits,
      challenges: sanitized.challenges,
      prompt: sanitized.prompt,
      degradedReason,
    });

  const plan =
    input.prepared ??
    (await prepareAiExecution({
      mode: input.mode,
      panelRole,
      env: input.env,
      db: input.db,
      userId: input.userId,
      byokApiKey: input.byokApiKey,
      byokProvider: input.byokProvider,
      byokModel: input.byokModel,
      modelFactory: input.modelFactory,
    }));

  if (plan.kind === 'fallback') {
    const mappedReason: EvaluationDegradedReason =
      plan.degradedReason === 'INVALID_BYOK' ? 'NO_API_KEY' : plan.degradedReason;

    return fallback(mappedReason);
  }

  const { resolvedModel, secretsToRedact } = plan;

  const instructions = buildSystemInstructions(input.mode, panelRole);

  const prompt = buildSpotlitPrompt({
    mode: input.mode,
    panelRole,
    caseData: sanitized.caseData,
    exhibits: sanitized.exhibits,
    challenges: sanitized.challenges,
    prompt: sanitized.prompt,
    latestEvaluationSummary: sanitized.latestEvaluationSummary,
  });

  try {
    let streamError: unknown = null;

    if (input.mode === 'evaluate') {
      const result = streamText({
        model: resolvedModel.model,
        instructions,
        prompt,
        maxOutputTokens: AI_LIMITS.evaluateMaxOutputTokens,
        output: Output.object({ schema: FullEvalPayloadSchema }),
        onError: ({ error }) => {
          streamError = error;
        },
      });

      for await (const partial of result.partialOutputStream) {
        callbacks.onPartial?.(redactUnknownDeep(partial, secretsToRedact));
      }

      if (streamError !== null) {
        throw streamError;
      }

      const parsed = await result.output;

      const groundedEval = groundEvidenceLedger(
        EvaluationOutputSchema.parse({
          panelRole,
          verdict: parsed.verdict,
          summary: redactSecret(parsed.summary, secretsToRedact),
          scores: parsed.scores,
          killCriteria: parsed.killCriteria.map((item) => ({
            ...item,
            code: redactSecret(item.code, secretsToRedact),
            statement: redactSecret(item.statement, secretsToRedact),
          })),
          evidenceLedger: parsed.evidenceLedger.map((entry) => ({
            ...entry,
            claim: redactSecret(entry.claim, secretsToRedact),
          })),
        }),
        sanitized.exhibits,
      );

      const nextExperiment = redactNextExperiment(parsed.nextExperiment, secretsToRedact);

      const openuiSpec = compileEvaluationToOpenUI({
        panelRole,
        verdict: groundedEval.verdict,
        summary: groundedEval.summary,
        scores: groundedEval.scores,
        killCriteria: groundedEval.killCriteria,
        evidenceLedger: groundedEval.evidenceLedger,
        exhibits: sanitized.exhibits,
        nextExperiment,
        modelId: resolvedModel.modelId,
        degradedReason: null,
      });

      return {
        mode: 'evaluate',
        modelId: resolvedModel.modelId,
        degraded: false,
        degradedReason: null,
        apiKeySource: resolvedModel.apiKeySource,
        evaluation: groundedEval,
        draftCritique: null,
        assistantText: groundedEval.summary,
        nextExperiment,
        openuiSpec,
      } satisfies EvaluationResult;
    }

    if (input.mode === 'draft') {
      const result = streamText({
        model: resolvedModel.model,
        instructions,
        prompt,
        maxOutputTokens: AI_LIMITS.draftCopilotMaxOutputTokens,
        output: Output.object({ schema: DraftCritiqueOutputSchema }),
        onError: ({ error }) => {
          streamError = error;
        },
      });

      for await (const partial of result.partialOutputStream) {
        callbacks.onPartial?.(redactUnknownDeep(partial, secretsToRedact));
      }

      if (streamError !== null) {
        throw streamError;
      }

      const parsed = await result.output;

      const draftCritique = DraftCritiqueOutputSchema.parse(
        redactUnknownDeep(parsed, secretsToRedact),
      );

      const openuiSpec = compileDraftCritiqueToOpenUI({
        critique: draftCritique,
        modelId: resolvedModel.modelId,
        degradedReason: null,
      });

      return {
        mode: 'draft',
        modelId: resolvedModel.modelId,
        degraded: false,
        degradedReason: null,
        apiKeySource: resolvedModel.apiKeySource,
        evaluation: null,
        draftCritique,
        assistantText: draftCritique.summary,
        nextExperiment: draftCritique.nextExperiment,
        openuiSpec,
      } satisfies EvaluationResult;
    }

    const result = streamText({
      model: resolvedModel.model,
      instructions,
      prompt,
      maxOutputTokens: AI_LIMITS.draftCopilotMaxOutputTokens,
      onError: ({ error }) => {
        streamError = error;
      },
    });

    const redactor = createChunkedSecretRedactor(secretsToRedact);

    let assistantText = '';

    for await (const delta of result.textStream) {
      const safe = redactor.push(delta);

      if (safe) {
        assistantText += safe;

        callbacks.onTextDelta?.(safe);
      }
    }

    const tail = redactor.flush();

    if (tail) {
      assistantText += tail;

      callbacks.onTextDelta?.(tail);
    }

    if (streamError !== null) {
      throw streamError;
    }

    return {
      mode: 'copilot',
      modelId: resolvedModel.modelId,
      degraded: false,
      degradedReason: null,
      apiKeySource: resolvedModel.apiKeySource,
      evaluation: null,
      draftCritique: null,
      assistantText: assistantText.trim() || 'No response generated.',
      nextExperiment: null,
      openuiSpec: null,
    } satisfies EvaluationResult;
  } catch (error) {
    const rawMessage = error instanceof Error ? error.message : 'Unknown provider error';

    const safeMessage = redactSecret(rawMessage, secretsToRedact).slice(0, 200);

    const warnMessage = `[docket-ai] Falling back to heuristic evaluation: ${safeMessage}`;

    if (input.onWarning) {
      input.onWarning(warnMessage);
    } else {
      console.warn(warnMessage);
    }

    return fallback('PROVIDER_ERROR');
  }
}

export async function runStructuredEvaluation(input: RunStructuredEvaluationInput) {
  return streamStructuredEvaluation(input);
}
