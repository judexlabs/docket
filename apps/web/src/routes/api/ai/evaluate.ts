import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAiEvaluateRequest } from '../../../server/ai/http-handler.ts';
import type { DocketEnv } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function serveAiEvaluate({ request }: { request: Request }) {
  return handleAiEvaluateRequest(request, env as unknown as DocketEnv, getExecutionContext());
}

export const Route = createFileRoute('/api/ai/evaluate')({
  server: {
    handlers: {
      POST: serveAiEvaluate,
    },
  },
});
