import type { ExecutionContext } from '@cloudflare/workers-types';

const SESSION_COOKIE_NAMES = new Set([
  'better-auth.session_token',
  '__Secure-better-auth.session_token',
]);

const CASE_DETAIL_PATH_PATTERN = /^\/cases\/([^/]+)$/;

const ANON_SSR_CACHE_CONTROL = 'public, s-maxage=30, stale-while-revalidate=120';

const PRIVATE_NO_STORE_CACHE_CONTROL = 'private, no-store';

function isCacheableSsrPath(pathname: string) {
  if (pathname === '/') {
    return true;
  }

  const match = CASE_DETAIL_PATH_PATTERN.exec(pathname);

  if (!match?.[1]) {
    return false;
  }

  const segment = match[1];

  return segment !== '.' && segment !== '..' && !/%2f/i.test(segment) && !/%5c/i.test(segment);
}

function hasPrivateCacheDirective(cacheControl: string | null) {
  if (!cacheControl) {
    return false;
  }

  return cacheControl.split(',').some((directive) => {
    const name = directive.trim().toLowerCase().split('=')[0]?.trim();

    return name === 'private' || name === 'no-store';
  });
}

function withCacheControl(response: Response, cacheControl: string) {
  const headers = new Headers(response.headers);

  headers.set('Cache-Control', cacheControl);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function hasBetterAuthSessionCookie(cookieHeader: string | null) {
  if (!cookieHeader) {
    return false;
  }

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');

    if (eqIndex <= 0) {
      continue;
    }

    const name = part.slice(0, eqIndex).trim();

    if (SESSION_COOKIE_NAMES.has(name)) {
      return true;
    }
  }

  return false;
}

export async function withAnonymousSsrCache(
  request: Request,
  ctx: ExecutionContext,
  handler: () => Promise<Response>,
  cacheImpl?: Cache,
) {
  if (request.method !== 'GET') {
    return handler();
  }

  const url = new URL(request.url);

  if (!isCacheableSsrPath(url.pathname)) {
    return handler();
  }

  if (
    hasBetterAuthSessionCookie(request.headers.get('cookie')) ||
    request.headers.has('authorization') ||
    request.headers.has('x-api-key')
  ) {
    return withCacheControl(await handler(), PRIVATE_NO_STORE_CACHE_CONTROL);
  }

  const cache = cacheImpl ?? (globalThis.caches as { default?: Cache } | undefined)?.default;

  if (!cache) {
    return handler();
  }

  const cacheKey = new Request(request.url, { method: 'GET' });

  const cached = await cache.match(cacheKey);

  if (cached) {
    return cached;
  }

  const response = await handler();

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';

  if (
    response.status !== 200 ||
    !contentType.includes('text/html') ||
    response.headers.has('set-cookie') ||
    hasPrivateCacheDirective(response.headers.get('cache-control'))
  ) {
    return response;
  }

  const cacheableResponse = withCacheControl(response, ANON_SSR_CACHE_CONTROL);

  ctx.waitUntil(cache.put(cacheKey, cacheableResponse.clone()).catch(() => undefined));

  return cacheableResponse;
}
