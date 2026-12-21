import { randomBytes } from 'node:crypto';
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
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

function nonEmpty(value: string | undefined) {
  if (typeof value !== 'string') {
    return undefined;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : undefined;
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
    const stat = lstatSync(configPath);

    if (stat.isSymbolicLink() || !stat.isFile()) {
      return {} satisfies DocketCliConfig;
    }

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

  chmodSync(dir, 0o700);

  let existingStat: ReturnType<typeof lstatSync> | null = null;

  try {
    existingStat = lstatSync(configPath);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;

    if (code !== 'ENOENT') {
      throw error;
    }
  }

  if (existingStat) {
    if (existingStat.isSymbolicLink()) {
      throw new Error('Refusing to write credentials through a symbolic link.');
    }

    if (!existingStat.isFile()) {
      throw new Error('Refusing to overwrite a non-regular file with credentials.');
    }
  }

  const tempPath = join(dir, `.config.${randomBytes(8).toString('hex')}.tmp`);

  let fd: number | null = null;

  try {
    fd = openSync(tempPath, 'wx', 0o600);

    writeFileSync(fd, `${JSON.stringify(normalized, null, 2)}\n`, 'utf8');

    closeSync(fd);

    fd = null;

    chmodSync(tempPath, 0o600);

    renameSync(tempPath, configPath);
  } catch (error) {
    if (fd !== null) {
      try {
        closeSync(fd);
      } catch {
        fd = null;
      }
    }

    if (existsSync(tempPath)) {
      unlinkSync(tempPath);
    }

    throw error;
  }
}

export function resolveRuntimeConfig(opts: {
  urlOverride?: string;
  env?: Record<string, string | undefined>;
  configPath?: string;
}) {
  const env = opts.env ?? process.env;

  const fileConfig = readCliConfig(opts.configPath);

  const rawUrl =
    nonEmpty(opts.urlOverride) ??
    nonEmpty(env.DOCKET_API_URL) ??
    nonEmpty(fileConfig.apiUrl) ??
    DEFAULT_API_URL;

  const apiUrl = validateApiBaseUrl(rawUrl);

  const apiKey = nonEmpty(env.DOCKET_API_KEY) ?? nonEmpty(fileConfig.apiKey);

  return { apiUrl, apiKey };
}
