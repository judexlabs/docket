import { stripInvisibleAndComments } from '@judexlabs/docket-protocol';
import { z } from 'zod';
import { type DocketOpenUIBlock, DocketOpenUISpecSchema, specToOpenUILang } from './openui-spec.ts';
import { type ParsedAiEvaluationEvent, consumeAiStreamResponse } from './ai-stream.ts';

export const NextExperimentSchema = z.object({
  title: z.string().min(1).max(160),
  hypothesis: z.string().min(1).max(600),
  successMetric: z.string().min(1).max(400),
  falsificationThreshold: z.string().min(1).max(400),
});

export const DraftCritiqueOutputSchema = z.object({
  readiness: z.enum(['READY', 'NEEDS_EVIDENCE', 'UNCLEAR_SCOPE']),
  missingSignals: z.array(z.string().min(1).max(400)).max(8),
  weakAssumptions: z.array(z.string().min(1).max(400)).max(8),
  suggestedSearchQueries: z.array(z.string().min(1).max(240)).max(6),
  summary: z.string().min(1).max(2000),
  nextExperiment: NextExperimentSchema,
});

export type DraftCritiqueOutput = z.infer<typeof DraftCritiqueOutputSchema>;

function cleanText(value: string, maxLength: number) {
  return stripInvisibleAndComments(value).replace(/\r\n/g, '\n').trim().slice(0, maxLength);
}

function cleanList(items: ReadonlyArray<string>, maxItems: number, maxLength: number) {
  return items
    .map((item) => cleanText(item, maxLength))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}

export function compileDraftCritiqueToOpenUI(input: {
  critique: DraftCritiqueOutput;
  modelId?: string | null;
  degradedReason?: string | null;
}) {
  const blocks: DocketOpenUIBlock[] = [
    {
      type: 'DraftReadinessCard',
      readiness: input.critique.readiness,
      summary: cleanText(input.critique.summary, 2000) || 'Draft critique completed.',
      missingSignals: cleanList(input.critique.missingSignals, 8, 400),
      weakAssumptions: cleanList(input.critique.weakAssumptions, 8, 400),
      suggestedSearchQueries: cleanList(input.critique.suggestedSearchQueries, 6, 240),
      modelId: input.modelId ? cleanText(input.modelId, 160) : null,
      degradedReason: input.degradedReason ? cleanText(input.degradedReason, 80) : null,
    },
    {
      type: 'NextExperimentCard',
      title: cleanText(input.critique.nextExperiment.title, 160) || 'Run falsification test',
      hypothesis: cleanText(input.critique.nextExperiment.hypothesis, 600) || 'Hypothesis pending.',
      successMetric:
        cleanText(input.critique.nextExperiment.successMetric, 400) || 'Metric pending.',
      falsificationThreshold:
        cleanText(input.critique.nextExperiment.falsificationThreshold, 400) ||
        'Threshold pending.',
    },
  ];

  return DocketOpenUISpecSchema.parse({
    version: '1.0.0',
    blocks,
    openuiLang: specToOpenUILang(blocks),
  });
}

export async function streamDraftCritique(
  input: {
    headers: Record<string, string>;
    draft: {
      title: string;
      oneLiner: string;
      targetPersona?: string;
      category?: string;
      bodyText?: string;
      exhibits?: ReadonlyArray<{
        id: string;
        signalType: string;
        sourceUrl: string;
        excerptText: string;
        verificationStatus: 'PENDING';
      }>;
    };
  },
  callbacks: {
    onPartial: (partial: Record<string, unknown>) => void;
    onTextDelta: (delta: string) => void;
    onEvaluation: (evaluation: ParsedAiEvaluationEvent) => void;
  },
) {
  const response = await fetch('/api/ai/evaluate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...input.headers },
    body: JSON.stringify({
      mode: 'draft',
      panelRole: 'INTAKE_TRIAGE',
      draft: input.draft,
    }),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;

    throw new Error(body?.message ?? `Draft critique failed (${response.status}).`);
  }

  return consumeAiStreamResponse(response, {
    onPartial: (partial) => {
      if (partial && typeof partial === 'object' && !Array.isArray(partial)) {
        callbacks.onPartial(partial as Record<string, unknown>);
      }
    },
    onTextDelta: callbacks.onTextDelta,
    onEvaluation: callbacks.onEvaluation,
  });
}
