import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import type { DocketEnv } from '../../server/env.ts';
import { getExecutionContext } from '../../server/execution-context.ts';
import { handleMcpRequest } from '../../server/mcp/handler.ts';

async function serveMcp({ request }: { request: Request }) {
  return handleMcpRequest(request, env as unknown as DocketEnv, getExecutionContext());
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
