import { ORPCError } from '@orpc/server';

export function requireFirstRow<T>(rows: readonly T[], label: string): T {
  const row = rows[0];

  if (row === undefined) {
    throw new ORPCError('INTERNAL_SERVER_ERROR', {
      message: `Expected database operation to return a ${label} row.`,
    });
  }

  return row;
}
