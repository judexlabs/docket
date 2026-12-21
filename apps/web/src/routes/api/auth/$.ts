import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { createAuth } from '../../../lib/auth.ts';
import type { DocketEnv } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function handleAuthRequest({ request }: { request: Request }) {
  const auth = createAuth(env as unknown as DocketEnv, getExecutionContext());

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
