import { type DocketOpenUISpec, parseStoredOpenUISpec } from './openui-spec.ts';

export interface ParsedAiEvaluationEvent {
  mode: string;
  modelId: string;
  degraded: boolean;
  degradedReason: string | null;
  apiKeySource: string;
  draftCritique?: Record<string, unknown> | null;
  openuiSpec: DocketOpenUISpec | null;
}

interface AiStreamCallbacks {
  onTextDelta?: (delta: string) => void;
  onPartial?: (partial: unknown) => void;
  onEvaluation?: (evaluation: ParsedAiEvaluationEvent) => void;
}

interface ParsedAiStreamResult {
  assistantText: string;
  evaluation: ParsedAiEvaluationEvent | null;
}

function asRecord(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
}

function parseEvaluationPayload(data: Record<string, unknown>) {
  const rawSpec = data.openuiSpec;

  const parsedSpec =
    rawSpec && typeof rawSpec === 'object'
      ? parseStoredOpenUISpec(rawSpec as DocketOpenUISpec)
      : typeof rawSpec === 'string'
        ? parseStoredOpenUISpec(rawSpec)
        : null;

  return {
    mode: typeof data.mode === 'string' ? data.mode : 'draft',
    modelId: typeof data.modelId === 'string' ? data.modelId : 'docket-heuristic-v1',
    degraded: Boolean(data.degraded),
    degradedReason: typeof data.degradedReason === 'string' ? data.degradedReason : null,
    apiKeySource: typeof data.apiKeySource === 'string' ? data.apiKeySource : 'none',
    draftCritique: asRecord(data.draftCritique),
    openuiSpec: parsedSpec,
  } satisfies ParsedAiEvaluationEvent;
}

function processSseLine(
  line: string,
  state: { assistantText: string; evaluation: ParsedAiEvaluationEvent | null },
  callbacks: AiStreamCallbacks,
) {
  const trimmed = line.trim();

  if (!trimmed.startsWith('data:')) {
    return;
  }

  const payload = trimmed.slice(5).trim();

  if (!payload || payload === '[DONE]') {
    return;
  }

  let event: Record<string, unknown> | null = null;

  try {
    event = asRecord(JSON.parse(payload));
  } catch {
    return;
  }

  if (!event) {
    return;
  }

  if (event.type === 'text-delta' && typeof event.delta === 'string') {
    state.assistantText += event.delta;

    callbacks.onTextDelta?.(event.delta);

    return;
  }

  if (event.type === 'data-docket-partial') {
    const data = asRecord(event.data);

    const partial = data && 'partial' in data ? data.partial : event.data;

    if (partial !== undefined) {
      callbacks.onPartial?.(partial);
    }

    return;
  }

  if (event.type === 'data-docket-evaluation') {
    const data = asRecord(event.data);

    if (!data) {
      return;
    }

    const parsed = parseEvaluationPayload(data);

    state.evaluation = parsed;

    callbacks.onEvaluation?.(parsed);
  }
}

export async function consumeAiStreamResponse(
  response: Response,
  callbacks: AiStreamCallbacks = {},
) {
  const state = {
    assistantText: '',
    evaluation: null as ParsedAiEvaluationEvent | null,
  };

  if (!response.body) {
    const fallbackText = await response.text();

    for (const line of fallbackText.split(/\r?\n/)) {
      processSseLine(line, state, callbacks);
    }

    return state satisfies ParsedAiStreamResult;
  }

  const reader = response.body.getReader();

  const decoder = new TextDecoder();

  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();

    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });

    const lines = buffer.split(/\r?\n/);

    buffer = lines.pop() ?? '';

    for (const line of lines) {
      processSseLine(line, state, callbacks);
    }
  }

  buffer += decoder.decode();

  if (buffer.length > 0) {
    for (const line of buffer.split(/\r?\n/)) {
      processSseLine(line, state, callbacks);
    }
  }

  return state satisfies ParsedAiStreamResult;
}

export async function parseAiStreamResponse(response: Response) {
  return consumeAiStreamResponse(response);
}

export function extractErrorMessage(err: unknown, fallback = 'Request failed. Please try again.') {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message;
  }

  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message;

    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }

  return fallback;
}
