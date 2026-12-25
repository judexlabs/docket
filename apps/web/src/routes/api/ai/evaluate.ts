import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAiEvaluateRequest } from '../../../server/ai/http-handler.ts';
import { readDocketEnv } from '../../../server/read-env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function serveAiEvaluate({ request }: { request: Request }) {
  return handleAiEvaluateRequest(request, readDocketEnv(env), getExecutionContext());
}

export const Route = createFileRoute('/api/ai/evaluate')({
  server: {
    handlers: {
      POST: serveAiEvaluate,
    },
  },
});
