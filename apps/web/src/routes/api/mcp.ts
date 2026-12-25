import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { readDocketEnv } from '../../server/read-env.ts';
import { getExecutionContext } from '../../server/execution-context.ts';
import { handleMcpRequest } from '../../server/mcp/handler.ts';

async function serveMcp({ request }: { request: Request }) {
  return handleMcpRequest(request, readDocketEnv(env), getExecutionContext());
}

export const Route = createFileRoute('/api/mcp')({
  server: {
    handlers: {
      POST: serveMcp,
      GET: serveMcp,
      PUT: serveMcp,
      PATCH: serveMcp,
      DELETE: serveMcp,
      HEAD: serveMcp,
    },
  },
});
