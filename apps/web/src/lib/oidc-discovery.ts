import { sha256Hex } from '@judexlabs/docket-protocol';
import { genericOAuth, type GenericOAuthConfig } from 'better-auth/plugins/generic-oauth';

const DEFAULT_DISCOVERY_TIMEOUT_MS = 5_000;

const POSITIVE_CACHE_TTL_MS = 5 * 60 * 1000;

const NEGATIVE_CACHE_TTL_MS = 30 * 1000;

const MAX_CACHE_ENTRIES = 8;

type OAuthPluginReturn = ReturnType<typeof genericOAuth>;

type InitResult = Awaited<ReturnType<OAuthPluginReturn['init']>>;

type SocialProviderEntry = InitResult['context']['socialProviders'][number];

interface DiscoveryDocument {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
}

interface CacheEntry {
  provider: SocialProviderEntry | null;
  expiresAt: number;
}

const oidcProviderCache = new Map<string, CacheEntry>();

function isValidHttpsOrLocalUrl(raw: unknown) {
  if (typeof raw !== 'string' || raw.length === 0) {
    return false;
  }

  try {
    const parsed = new URL(raw);

    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    return parsed.protocol === 'https:' || isLocalHttp;
  } catch {
    return false;
  }
}

function isValidDiscoveryDocument(data: unknown): data is DiscoveryDocument {
  if (!data || typeof data !== 'object') {
    return false;
  }

  const record = data as Record<string, unknown>;

  return (
    isValidHttpsOrLocalUrl(record.issuer) &&
    isValidHttpsOrLocalUrl(record.authorization_endpoint) &&
    isValidHttpsOrLocalUrl(record.token_endpoint) &&
    isValidHttpsOrLocalUrl(record.jwks_uri)
  );
}

function writeCacheEntry(key: string, entry: CacheEntry) {
  if (oidcProviderCache.size >= MAX_CACHE_ENTRIES && !oidcProviderCache.has(key)) {
    const oldestKey = oidcProviderCache.keys().next().value;

    if (oldestKey !== undefined) {
      oidcProviderCache.delete(oldestKey);
    }
  }

  oidcProviderCache.set(key, entry);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function fetchOidcDiscovery(
  discoveryUrl: string,
  opts?: { timeoutMs?: number; fetchFn?: typeof fetch },
) {
  const timeoutMs = opts?.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS;

  const fetchImpl = opts?.fetchFn ?? globalThis.fetch;

  try {
    const response = await fetchImpl(discoveryUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!response.ok) {
      return null;
    }

    const payload: unknown = await response.json();

    return isValidDiscoveryDocument(payload) ? payload : null;
  } catch {
    return null;
  }
}

export function clearOidcDiscoveryCache() {
  oidcProviderCache.clear();
}

export function createCachedOidcPlugin(
  config: GenericOAuthConfig<'oidc'>,
  opts?: { timeoutMs?: number },
) {
  const plugin = genericOAuth({ config: [config] });

  const originalInit = plugin.init;

  const timeoutMs = opts?.timeoutMs ?? DEFAULT_DISCOVERY_TIMEOUT_MS;

  return {
    ...plugin,
    init: async (ctx) => {
      const discoveryUrl = config.discoveryUrl;

      if (!discoveryUrl) {
        return originalInit(ctx);
      }

      const secretDigest = await sha256Hex(config.clientSecret ?? '');

      const cacheKey = JSON.stringify([
        discoveryUrl,
        config.clientId,
        secretDigest,
        config.name ?? '',
        Boolean(config.disableSignUp),
        ctx.baseURL,
      ]);

      const now = Date.now();

      const cached = oidcProviderCache.get(cacheKey);

      if (cached && cached.expiresAt > now) {
        if (!cached.provider) {
          return {
            context: {
              socialProviders: ctx.socialProviders,
              genericOAuthPendingDiscovery: new Map(),
            },
          };
        }

        return {
          context: {
            socialProviders: [cached.provider, ...ctx.socialProviders],
            genericOAuthPendingDiscovery: new Map(),
          },
        };
      }

      const discovered = await fetchOidcDiscovery(discoveryUrl, { timeoutMs });

      if (!discovered) {
        writeCacheEntry(cacheKey, { provider: null, expiresAt: now + NEGATIVE_CACHE_TTL_MS });

        return {
          context: {
            socialProviders: ctx.socialProviders,
            genericOAuthPendingDiscovery: new Map(),
          },
        };
      }

      const initialized = await withTimeout(
        originalInit(ctx).catch(() => null),
        timeoutMs,
      );

      const builtProvider = initialized?.context.socialProviders.find(
        (entry) => entry.id === config.providerId,
      );

      if (!initialized || !builtProvider) {
        writeCacheEntry(cacheKey, { provider: null, expiresAt: now + NEGATIVE_CACHE_TTL_MS });

        return {
          context: {
            socialProviders: ctx.socialProviders,
            genericOAuthPendingDiscovery: new Map(),
          },
        };
      }

      writeCacheEntry(cacheKey, {
        provider: builtProvider,
        expiresAt: now + POSITIVE_CACHE_TTL_MS,
      });

      return initialized;
    },
  } satisfies OAuthPluginReturn;
}
