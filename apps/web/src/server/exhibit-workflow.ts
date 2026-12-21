import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import { exhibits } from '../db/schema.ts';
import { recomputeCaseAggregates } from './case-aggregates.ts';
import type { DocketEnv } from './env.ts';
import { verifyExhibitUrl } from './exhibit-fetcher.ts';

export interface ExhibitVerificationParams {
  exhibitId: string;
  caseId: string;
  url: string;
  userId: string;
}

export class ExhibitVerificationWorkflow extends WorkflowEntrypoint<
  DocketEnv,
  ExhibitVerificationParams
> {
  override async run(
    event: Readonly<WorkflowEvent<ExhibitVerificationParams>>,
    step: WorkflowStep,
  ) {
    const { exhibitId, caseId, url, userId } = event.payload;

    const result = await step.do(
      'verify-url',
      {
        retries: { limit: 1, delay: '5 seconds', backoff: 'constant' },
      },
      async () => {
        const db = createDb(this.env.DB);

        return verifyExhibitUrl(url, {
          db,
          bucket: this.env.EXHIBITS_BUCKET,
          browser: this.env.BROWSER,
          env: this.env,
          userId,
          caseId,
          exhibitId,
        });
      },
    );

    await step.do(
      'persist-verification',
      {
        retries: { limit: 1, delay: '2 seconds', backoff: 'constant' },
      },
      async () => {
        const db = createDb(this.env.DB);

        const nowMs = Date.now();

        await db
          .update(exhibits)
          .set({
            verificationStatus: result.verificationStatus,
            httpStatus: result.httpStatus,
            snapshotSha256: result.snapshotSha256,
            r2SnapshotKey: result.r2SnapshotKey,
            verifiedAt: result.verificationStatus === 'VERIFIED' ? nowMs : null,
          })
          .where(eq(exhibits.id, exhibitId));

        await recomputeCaseAggregates(db, caseId, nowMs);

        return {
          exhibitId,
          verificationStatus: result.verificationStatus,
          source: result.source,
        };
      },
    );

    return {
      exhibitId,
      verificationStatus: result.verificationStatus,
      source: result.source,
    };
  }
}
