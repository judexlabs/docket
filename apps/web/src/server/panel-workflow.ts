import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import type { DocketEnv } from './env.ts';
import { type PanelReviewParams, executePanelWorkflowSteps } from './panel/executor.ts';

export type { PanelReviewParams };

export class PanelReviewWorkflow extends WorkflowEntrypoint<DocketEnv, PanelReviewParams> {
  override async run(event: Readonly<WorkflowEvent<PanelReviewParams>>, step: WorkflowStep) {
    return executePanelWorkflowSteps(this.env, event.payload, {
      do: async (name, options, callback) =>
        step.do(name, options, callback as () => Promise<never>),
    });
  }
}
