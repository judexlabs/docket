import { env } from 'cloudflare:workers';
import { createFileRoute } from '@tanstack/react-router';
import { handleAiPanelRequest } from '../../../server/ai/panel-http-handler.ts';
import type { DocketEnv } from '../../../server/env.ts';
import { getExecutionContext } from '../../../server/execution-context.ts';

async function serveAiPanel({ request }: { request: Request }) {
  return handleAiPanelRequest(request, env as unknown as DocketEnv, getExecutionContext());
}

export const Route = createFileRoute('/api/ai/panel')({
  server: {
    handlers: {
      POST: serveAiPanel,
    },
  },
});
