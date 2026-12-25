import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAuthApiRequest } from '../../../lib/auth.ts';
import { readDocketEnv } from '../../../server/read-env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function handleAuthRequest({ request }: { request: Request }) {
  const typedEnv = readDocketEnv(env);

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
