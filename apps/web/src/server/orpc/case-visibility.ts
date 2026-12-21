import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { DocketDb } from '../../db/index.ts';
import { cases } from '../../db/schema.ts';
import type { AuthActor } from '../auth-context.ts';

export async function assertCaseReadable(db: DocketDb, caseId: string, actor: AuthActor | null) {
  const [caseRow] = await db
    .select({
      id: cases.id,
      hiddenAt: cases.hiddenAt,
      deletedAt: cases.deletedAt,
    })
    .from(cases)
    .where(eq(cases.id, caseId))
    .limit(1);

  const isMod = actor?.user.role === 'mod' || actor?.user.role === 'admin';

  if (!caseRow || caseRow.deletedAt !== null || (caseRow.hiddenAt !== null && !isMod)) {
    throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
  }

  return caseRow;
}
