import {
  type LifecycleState,
  canTransitionCase,
  sanitizeTiptapDoc,
} from '@judexlabs/docket-protocol';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { cases } from '../../db/schema.ts';
import { readCaseTransitionCounts } from '../case-aggregates.ts';
import { enforceScopeAndRateLimit, mutationProcedure } from './context.ts';

const CaseUpdateInputSchema = z
  .object({
    caseId: z.string().min(1),
    title: z.string().trim().min(3).max(160).optional(),
    oneLiner: z.string().trim().min(10).max(280).optional(),
    targetPersona: z.string().trim().min(2).max(160).optional(),
    category: z.string().trim().min(1).max(64).optional(),
    bodyJson: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.oneLiner !== undefined ||
      value.targetPersona !== undefined ||
      value.category !== undefined ||
      value.bodyJson !== undefined,
    { message: 'At least one field must be provided to update a case.' },
  );

export function resolveCaseActorRole(
  role: 'user' | 'mod' | 'admin',
  userId: string,
  authorId: string,
) {
  if (role === 'admin' || role === 'mod') {
    return role;
  }

  if (userId === authorId) {
    return 'author' as const;
  }

  return null;
}

export const casesUpdateProcedures = {
  update: mutationProcedure.input(CaseUpdateInputSchema).handler(async ({ input, context }) => {
    await enforceScopeAndRateLimit(context, {
      scope: 'cases:write',
      action: 'case:transition',
      limit: 30,
      windowSeconds: 3600,
    });

    const [caseRow] = await context.db
      .select()
      .from(cases)
      .where(and(eq(cases.id, input.caseId), isNull(cases.deletedAt)))
      .limit(1);

    if (!caseRow) {
      throw new ORPCError('NOT_FOUND', { message: 'Case not found.' });
    }

    const actorRole = resolveCaseActorRole(
      context.actor.user.role,
      context.actor.user.id,
      caseRow.authorId,
    );

    if (!actorRole) {
      throw new ORPCError('FORBIDDEN', {
        message: 'You are not permitted to edit this case.',
      });
    }

    const currentState = caseRow.lifecycleState as LifecycleState;

    if (currentState === 'DISMISSED' || currentState === 'PRECEDENT') {
      throw new ORPCError('FORBIDDEN', {
        message: 'DISMISSED and PRECEDENT cases cannot be edited.',
      });
    }

    const nextTitle = input.title ?? caseRow.title;

    const nextOneLiner = input.oneLiner ?? caseRow.oneLiner;

    const nextTargetPersona = input.targetPersona ?? caseRow.targetPersona;

    const nextCategory =
      input.category !== undefined ? input.category.toLowerCase() : caseRow.category;

    let nextBodyJson = caseRow.bodyJson;

    let nextBodyText = caseRow.bodyText;

    if (input.bodyJson !== undefined) {
      const sanitized = sanitizeTiptapDoc(input.bodyJson);

      nextBodyJson = JSON.stringify(sanitized.json);

      nextBodyText = sanitized.plainText;
    }

    const substantiveChanged =
      nextTitle !== caseRow.title ||
      nextOneLiner !== caseRow.oneLiner ||
      nextTargetPersona !== caseRow.targetPersona ||
      nextBodyJson !== caseRow.bodyJson ||
      nextBodyText !== caseRow.bodyText;

    const anyChanged = substantiveChanged || nextCategory !== caseRow.category;

    if (!anyChanged) {
      return caseRow;
    }

    let nextState: LifecycleState = currentState;

    if (substantiveChanged && currentState === 'VIABLE') {
      const counts = await readCaseTransitionCounts(context.db, caseRow.id);

      const transition = canTransitionCase('VIABLE', 'EXAMINING', {
        actor: actorRole,
        verifiedExhibitCount: counts.verifiedExhibitCount,
        openCriticalEvidenceChallenges: counts.openCriticalEvidenceChallenges,
        openCriticalKillCriteria: counts.openCriticalKillCriteria,
        editReason: 'substantive_edit',
      });

      if (!transition.allowed) {
        throw new ORPCError('FORBIDDEN', {
          message: transition.reason ?? 'Case demotion on substantive edit is not permitted.',
        });
      }

      nextState = 'EXAMINING';
    }

    const nowMs = Date.now();

    const [updated] = await context.db
      .update(cases)
      .set({
        title: nextTitle,
        oneLiner: nextOneLiner,
        targetPersona: nextTargetPersona,
        category: nextCategory,
        bodyJson: nextBodyJson,
        bodyText: nextBodyText,
        lifecycleState: nextState,
        editedAt: substantiveChanged ? nowMs : caseRow.editedAt,
        updatedAt: nowMs,
      })
      .where(
        and(
          eq(cases.id, caseRow.id),
          eq(cases.lifecycleState, currentState),
          isNull(cases.deletedAt),
        ),
      )
      .returning();

    if (!updated) {
      throw new ORPCError('CONFLICT', {
        message: 'Case lifecycle state changed concurrently.',
      });
    }

    return updated;
  }),
};
