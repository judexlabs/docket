import type { ByokProvider } from '../server/ai/rubrics.ts';

const BYOK_KEY_STORAGE = 'docket-byok-api-key';

const BYOK_PROVIDER_STORAGE = 'docket-byok-provider';

const BYOK_MODEL_STORAGE = 'docket-byok-model';

const VALID_PROVIDERS = new Set<ByokProvider>(['openai', 'anthropic', 'google', 'openrouter']);

export interface StoredByokSession {
  apiKey: string;
  provider: ByokProvider;
  model: string;
}

export function normalizeByokProvider(raw: string | null | undefined) {
  const candidate = raw?.trim().toLowerCase() as ByokProvider | undefined;

  return candidate && VALID_PROVIDERS.has(candidate) ? candidate : 'openai';
}

export function readByokSession() {
  try {
    const apiKey = window.sessionStorage.getItem(BYOK_KEY_STORAGE) ?? '';

    const provider = normalizeByokProvider(window.sessionStorage.getItem(BYOK_PROVIDER_STORAGE));

    const model = window.sessionStorage.getItem(BYOK_MODEL_STORAGE) ?? '';

    return { apiKey, provider, model } satisfies StoredByokSession;
  } catch {
    return { apiKey: '', provider: 'openai', model: '' } satisfies StoredByokSession;
  }
}

export function writeByokSession(session: StoredByokSession) {
  try {
    const trimmedKey = session.apiKey.trim();

    if (trimmedKey.length === 0) {
      window.sessionStorage.removeItem(BYOK_KEY_STORAGE);
    } else {
      window.sessionStorage.setItem(BYOK_KEY_STORAGE, trimmedKey);
    }

    window.sessionStorage.setItem(BYOK_PROVIDER_STORAGE, normalizeByokProvider(session.provider));

    const trimmedModel = session.model.trim();

    if (trimmedModel.length === 0) {
      window.sessionStorage.removeItem(BYOK_MODEL_STORAGE);
    } else {
      window.sessionStorage.setItem(BYOK_MODEL_STORAGE, trimmedModel);
    }
  } catch {
    return;
  }
}

export function clearByokSession() {
  try {
    window.sessionStorage.removeItem(BYOK_KEY_STORAGE);

    window.sessionStorage.removeItem(BYOK_PROVIDER_STORAGE);

    window.sessionStorage.removeItem(BYOK_MODEL_STORAGE);
  } catch {
    return;
  }
}
