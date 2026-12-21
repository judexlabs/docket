import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_API_URL = 'https://docket.judexlabs.com';

export interface DocketCliConfig {
  apiUrl?: string;
  apiKey?: string;
}

function getDefaultConfigPath() {
  return join(homedir(), '.docket', 'config.json');
}

export function validateApiBaseUrl(raw: string) {
  const trimmed = raw.trim();

  if (trimmed.length === 0) {
    throw new Error('API base URL cannot be empty.');
  }

  let parsed: URL;

  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid API base URL: ${trimmed}`);
  }

  if (parsed.username || parsed.password) {
    throw new Error('API base URL must not contain embedded credentials.');
  }

  if (parsed.search || parsed.hash) {
    throw new Error('API base URL must not contain query parameters or fragments.');
  }

  const isLoopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Error('API base URL must use HTTPS (HTTP is allowed only for localhost/127.0.0.1).');
  }

  return parsed.toString().replace(/\/+$/, '');
}

export function readCliConfig(configPath = getDefaultConfigPath()) {
  if (!existsSync(configPath)) {
    return {} satisfies DocketCliConfig;
  }

  try {
    const raw = JSON.parse(readFileSync(configPath, 'utf8')) as unknown;

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return {} satisfies DocketCliConfig;
    }

    const record = raw as Record<string, unknown>;

    return {
      apiUrl: typeof record.apiUrl === 'string' ? record.apiUrl : undefined,
      apiKey: typeof record.apiKey === 'string' ? record.apiKey : undefined,
    } satisfies DocketCliConfig;
  } catch {
    return {} satisfies DocketCliConfig;
  }
}

export function writeCliConfig(config: DocketCliConfig, configPath = getDefaultConfigPath()) {
  const normalized: DocketCliConfig = {};

  if (config.apiUrl !== undefined) {
    normalized.apiUrl = validateApiBaseUrl(config.apiUrl);
  }

  if (config.apiKey !== undefined) {
    const key = config.apiKey.trim();

    if (key.length === 0) {
      throw new Error('API key cannot be empty.');
    }

    normalized.apiKey = key;
  }

  const dir = dirname(configPath);

  mkdirSync(dir, { recursive: true, mode: 0o700 });

  writeFileSync(configPath, `${JSON.stringify(normalized, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });

  chmodSync(configPath, 0o600);
}

export function resolveRuntimeConfig(opts: {
  urlOverride?: string;
  env?: Record<string, string | undefined>;
  configPath?: string;
}) {
  const env = opts.env ?? process.env;

  const fileConfig = readCliConfig(opts.configPath);

  const rawUrl = opts.urlOverride ?? env.DOCKET_API_URL ?? fileConfig.apiUrl ?? DEFAULT_API_URL;

  const apiUrl = validateApiBaseUrl(rawUrl);

  const rawKey = env.DOCKET_API_KEY ?? fileConfig.apiKey;

  const apiKey = rawKey && rawKey.trim().length > 0 ? rawKey.trim() : undefined;

  return { apiUrl, apiKey };
}
