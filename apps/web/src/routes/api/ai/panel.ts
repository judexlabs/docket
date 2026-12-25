import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAiPanelRequest } from '../../../server/ai/panel-http-handler.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';
import { readDocketEnv } from '../../../server/read-env.ts';

async function serveAiPanel({ request }: { request: Request }) {
  return handleAiPanelRequest(request, readDocketEnv(env), getExecutionContext());
}

export const Route = createFileRoute('/api/ai/panel')({
  server: {
    handlers: {
      POST: serveAiPanel,
    },
  },
});
