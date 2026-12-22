import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAuthApiRequest } from '../../../lib/auth.ts';
import type { DocketEnv } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function handleAuthRequest({ request }: { request: Request }) {
  const typedEnv = env as unknown as DocketEnv;

  return handleAuthApiRequest(request, typedEnv, getExecutionContext());
}

export const Route = createFileRoute('/api/auth/$')({
  server: {
    handlers: {
      GET: handleAuthRequest,
      POST: handleAuthRequest,
    },
  },
});
