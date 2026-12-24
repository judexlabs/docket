import { and, eq } from 'drizzle-orm';
import type { DocketDb } from '../db/index.ts';
import { exhibits } from '../db/schema.ts';
import { recomputeCaseAggregates } from './case-aggregates.ts';
import type { ExhibitVerificationResult } from './exhibit-fetcher.ts';
import { syncExhibitVerificationReputation } from './reputation.ts';

export async function persistExhibitVerificationResult(
  db: DocketDb,
  input: {
    exhibitId: string;
    caseId: string;
    result: ExhibitVerificationResult;
    nowMs?: number;
  },
) {
  const nowMs = input.nowMs ?? Date.now();

  const preserveOriginalHash = input.result.source === 'blocked' || input.result.source === 'error';

  const updated = await db
    .update(exhibits)
    .set({
      verificationStatus: input.result.verificationStatus,
      httpStatus: input.result.httpStatus,
      ...(preserveOriginalHash ? {} : { snapshotSha256: input.result.snapshotSha256 }),
      r2SnapshotKey: input.result.r2SnapshotKey,
      excerptMatchStatus: input.result.excerptMatchStatus,
      excerptMatchScore: input.result.excerptMatchScore,
      fetchedPreview: input.result.fetchedPreview,
      verificationNote: input.result.verificationNote,
      verifiedAt: input.result.verificationStatus === 'VERIFIED' ? nowMs : null,
    })
    .where(and(eq(exhibits.id, input.exhibitId), eq(exhibits.verificationStatus, 'PENDING')))
    .returning({ id: exhibits.id, authorId: exhibits.authorId });

  if (updated.length > 0) {
    const row = updated[0]!;

    await recomputeCaseAggregates(db, input.caseId, nowMs);

    await syncExhibitVerificationReputation(db, {
      exhibitId: row.id,
      authorId: row.authorId,
      verified: input.result.verificationStatus === 'VERIFIED',
      nowMs,
    });
  }

  return {
    exhibitId: input.exhibitId,
    updated: updated.length > 0,
    verificationStatus: input.result.verificationStatus,
    source: input.result.source,
  };
}
