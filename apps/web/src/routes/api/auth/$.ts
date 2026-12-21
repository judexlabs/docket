import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { createAuth } from '../../../lib/auth.ts';
import { type DocketEnv, isFlagEnabled } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

const OIDC_PATH_SEGMENTS = [
  '/oauth2/',
  '/callback/',
  '/sign-in/oauth2',
  '/sign-in/social',
  '/link-social',
];

function isOidcAuthPath(pathname: string) {
  return OIDC_PATH_SEGMENTS.some((segment) => pathname.includes(segment));
}

async function handleAuthRequest({ request }: { request: Request }) {
  const typedEnv = env as unknown as DocketEnv;

  const { pathname } = new URL(request.url);

  if (!isFlagEnabled(typedEnv.ENABLE_SIGNUPS, true) && pathname.startsWith('/api/auth/sign-up')) {
    return Response.json(
      { message: 'Signups are currently disabled.', code: 'SIGNUPS_DISABLED' },
      { status: 403 },
    );
  }

  const auth = createAuth(typedEnv, getExecutionContext(), {
    includeOidc: isOidcAuthPath(pathname),
  });

  return auth.handler(request);
}

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: handleAuthRequest,
      POST: handleAuthRequest,
    },
  },
});
