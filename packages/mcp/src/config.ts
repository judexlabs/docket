import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DEFAULT_API_URL = 'https://docket.judexlabs.com';

export interface McpRuntimeConfig {
  apiUrl: string;
  apiKey?: string;
}

export class DocketRpcError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);

    this.name = 'DocketRpcError';

    this.status = status;
  }
}

function nonEmpty(value: string | undefined) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : undefined;
}

function normalizeApiUrl(raw: string) {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    throw new Error('DOCKET_API_URL cannot be empty.');
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid DOCKET_API_URL: ${trimmed}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('DOCKET_API_URL must not embed credentials.');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('DOCKET_API_URL must not contain query parameters or fragments.');
  }

  const isLoopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('DOCKET_API_URL must use HTTPS (HTTP allowed only for localhost/127.0.0.1).');
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function readStoredMcpConfig(configPath = join(homedir(), '.docket', 'config.json')) {
  if (!existsSync(configPath)) {
    return {} as { apiUrl?: string; apiKey?: string };
  }

  try {
    const stat = lstatSync(configPath);

    if (stat.isSymbolicLink() || !stat.isFile()) {
      return {} as { apiUrl?: string; apiKey?: string };
    }

    const parsed = JSON.parse(readFileSync(configPath, 'utf8')) as Record<string, unknown>;

    return {
      apiUrl: typeof parsed.apiUrl === 'string' ? parsed.apiUrl : undefined,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : undefined,
    };
  } catch {
    return {} as { apiUrl?: string; apiKey?: string };
  }
}

export function resolveMcpConfig(overrides?: {
  apiUrl?: string;
  apiKey?: string;
  configPath?: string;
  env?: Record<string, string | undefined>;
}) {
  const env = overrides?.env ?? process.env;

  const stored = readStoredMcpConfig(overrides?.configPath);

  const apiUrl = normalizeApiUrl(
    nonEmpty(overrides?.apiUrl) ??
      nonEmpty(env.DOCKET_API_URL) ??
      nonEmpty(stored.apiUrl) ??
      DEFAULT_API_URL,
  );

  const hasExplicitApiKey = overrides !== undefined && 'apiKey' in overrides;

  const apiKey = hasExplicitApiKey
    ? nonEmpty(overrides.apiKey)
    : (nonEmpty(env.DOCKET_API_KEY) ?? nonEmpty(stored.apiKey));

  return { apiUrl, apiKey } satisfies McpRuntimeConfig;
}

export function createRpcCaller(
  config: McpRuntimeConfig,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
) {
  return async function callRpc<T>(path: string, input: unknown, requireAuth: boolean) {
    if (requireAuth && !config.apiKey) {
      throw new Error(
        'Write operations require DOCKET_API_KEY (or running `docket login`) with mcp:write and cases:write scopes.',
      );
    }

    const headers: Record<string, string> = { 'content-type': 'application/json' };

    if (config.apiKey) {
      headers.authorization = `Bearer ${config.apiKey}`;
    }

    const response = await fetchImpl(`${config.apiUrl}/api/rpc/${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ json: input }),
    });

    const bodyText = await response.text();

    let parsed: Record<string, unknown> | null = null;

    if (bodyText.length > 0) {
      try {
        parsed = JSON.parse(bodyText) as Record<string, unknown>;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      const inner = parsed?.json as Record<string, unknown> | undefined;

      const message =
        typeof inner?.message === 'string'
          ? inner.message
          : typeof parsed?.message === 'string'
            ? parsed.message
            : `Docket API returned HTTP ${response.status}.`;

      throw new DocketRpcError(response.status, message);
    }

    return (parsed && 'json' in parsed ? parsed.json : parsed) as T;
  };
}
