import type {
  ExecutionContext,
  ExportedHandler,
  Response as WorkerResponse,
} from '@cloudflare/workers-types';
import handler from '@tanstack/react-start/server-entry';
import type { DocketEnv } from './server/env.ts';
import { runWithExecutionContext } from './server/execution-context.ts';

const worker: ExportedHandler<DocketEnv> = {
  async fetch(request, _env, ctx: ExecutionContext) {
    const response = await runWithExecutionContext(ctx, () =>
      handler.fetch(request as unknown as Request),
    );

    return response as unknown as WorkerResponse;
  },
};

export { ExhibitVerificationWorkflow } from './server/exhibit-workflow.ts';

export { PanelReviewWorkflow } from './server/panel-workflow.ts';

export default worker;
