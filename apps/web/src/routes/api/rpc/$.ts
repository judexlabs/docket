import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import type { DocketEnv } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';
import { handleRpcRequest } from '../../../server/orpc/handler.ts';

async function serveRpc({ request }: { request: Request }) {
  return handleRpcRequest(request, env as unknown as DocketEnv, getExecutionContext());
}

export const Route = createFileRoute('/api/rpc/$')({
  server: {
    handlers: {
      POST: serveRpc,
      GET: serveRpc,
      PUT: serveRpc,
      PATCH: serveRpc,
      DELETE: serveRpc,
      HEAD: serveRpc,
    },
  },
});
