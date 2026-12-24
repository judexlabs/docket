import type {
  ExecutionContext,
  ExportedHandler,
  Response as WorkerResponse,
} from '@cloudflare/workers-types';
import handler from '@tanstack/react-start/server-entry';
import { createDb } from './db/index.ts';
import type { DocketEnv } from './server/env.ts';
import { runWithExecutionContext } from './server/execution-context.ts';
import { runDailyMaintenance } from './server/runtime/cron-maintenance.ts';
import { withAnonymousSsrCache } from './server/runtime/ssr-cache.ts';

const worker: ExportedHandler<DocketEnv> = {
  async fetch(request, _env, ctx: ExecutionContext) {
    const response = await runWithExecutionContext(ctx, () =>
      withAnonymousSsrCache(request as unknown as Request, ctx, async () =>
        handler.fetch(request as unknown as Request),
      ),
    );

    return response as unknown as WorkerResponse;
  },
  scheduled(_controller, env, ctx: ExecutionContext) {
    ctx.waitUntil(runDailyMaintenance(createDb(env.DB)));
  },
};

export { ExhibitVerificationWorkflow } from './server/exhibit-workflow.ts';

export { PanelReviewWorkflow } from './server/panel-workflow.ts';

export default worker;
