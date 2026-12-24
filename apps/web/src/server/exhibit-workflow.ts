import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { createDb } from '../db/index.ts';
import { exhibits } from '../db/schema.ts';
import type { DocketEnv } from './env.ts';
import { verifyExhibitUrl } from './exhibit-fetcher.ts';
import { persistExhibitVerificationResult } from './persist-exhibit.ts';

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

        const [exhibitRow] = await db
          .select({ excerptText: exhibits.excerptText })
          .from(exhibits)
          .where(eq(exhibits.id, exhibitId))
          .limit(1);

        return verifyExhibitUrl(url, {
          db,
          bucket: this.env.EXHIBITS_BUCKET,
          browser: this.env.BROWSER,
          env: this.env,
          userId,
          caseId,
          exhibitId,
          submittedExcerpt: exhibitRow?.excerptText,
        });
      },
    );

    return step.do(
      'persist-verification',
      {
        retries: { limit: 1, delay: '2 seconds', backoff: 'constant' },
      },
      async () => {
        const db = createDb(this.env.DB);

        return persistExhibitVerificationResult(db, {
          exhibitId,
          caseId,
          result,
        });
      },
    );
  }
}
