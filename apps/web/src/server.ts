import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import handler from '@tanstack/react-start/server-entry';
import { createDb } from './db/index.ts';
import type { DocketEnv } from './server/env.ts';
import { runWithExecutionContext } from './server/execution-context.ts';
import { runDailyMaintenance } from './server/runtime/cron-maintenance.ts';
import { withAnonymousSsrCache } from './server/runtime/ssr-cache.ts';

const worker = {
  async fetch(request: Request, _env: DocketEnv, ctx: ExecutionContext): Promise<Response> {
    return runWithExecutionContext(ctx, () =>
      withAnonymousSsrCache(request, ctx, async () => handler.fetch(request)),
    );
  },
  scheduled(_controller: ScheduledController, env: DocketEnv, ctx: ExecutionContext) {
    ctx.waitUntil(runDailyMaintenance(createDb(env.DB)));
  },
};

export { ExhibitVerificationWorkflow } from './server/exhibit-workflow.ts';

export { PanelReviewWorkflow } from './server/panel-workflow.ts';

export default worker;
