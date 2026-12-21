import { type DocketOpenUISpec, parseStoredOpenUISpec } from './openui-spec.ts';

const BYOK_STORAGE_KEY = 'docket-byok-api-key';

export interface ParsedAiEvaluationEvent {
  mode: string;
  modelId: string;
  degraded: boolean;
  degradedReason: string | null;
  apiKeySource: string;
  openuiSpec: DocketOpenUISpec | null;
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

export async function parseAiStreamResponse(response: Response) {
  const rawText = await response.text();

  const lines = rawText.split(/\r?\n/);

  let assistantText = '';

  let evaluation: ParsedAiEvaluationEvent | null = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed.startsWith('data:')) {
      continue;
    }

    const payload = trimmed.slice(5).trim();

    if (!payload || payload === '[DONE]') {
      continue;
    }

    let event: Record<string, unknown> | null = null;

    try {
      event = asRecord(JSON.parse(payload));
    } catch {
      continue;
    }

    if (!event) {
      continue;
    }

    if (event.type === 'text-delta' && typeof event.delta === 'string') {
      assistantText += event.delta;

      continue;
    }

    if (event.type === 'data-docket-evaluation') {
      const data = asRecord(event.data);

      if (!data) {
        continue;
      }

      const rawSpec = data.openuiSpec;

      const parsedSpec =
        rawSpec && typeof rawSpec === 'object'
          ? parseStoredOpenUISpec(rawSpec as DocketOpenUISpec)
          : typeof rawSpec === 'string'
            ? parseStoredOpenUISpec(rawSpec)
            : null;

      evaluation = {
        mode: typeof data.mode === 'string' ? data.mode : 'draft',
        modelId: typeof data.modelId === 'string' ? data.modelId : 'docket-heuristic-v1',
        degraded: Boolean(data.degraded),
        degradedReason: typeof data.degradedReason === 'string' ? data.degradedReason : null,
        apiKeySource: typeof data.apiKeySource === 'string' ? data.apiKeySource : 'none',
        openuiSpec: parsedSpec,
      };
    }
  }

  return { assistantText, evaluation } satisfies ParsedAiStreamResult;
}

export function readByokKeyFromSession() {
  try {
    return window.sessionStorage.getItem(BYOK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeByokKeyToSession(apiKey: string) {
  try {
    const trimmed = apiKey.trim();

    if (trimmed.length === 0) {
      window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(BYOK_STORAGE_KEY, trimmed);
    }
  } catch {
    return;
  }
}

export function clearByokKeyFromSession() {
  try {
    window.sessionStorage.removeItem(BYOK_STORAGE_KEY);
  } catch {
    return;
  }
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
