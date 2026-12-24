import type {
  ChallengeBasis,
  ChallengeSeverity,
  ChallengeStatus,
  EvaluationVerdict,
  LifecycleState,
  PrecedentOutcome,
} from './schemas.ts';

type CaseActor = 'author' | 'mod' | 'admin' | 'system';

type ChallengeActor = 'author' | 'challenger' | 'mod' | 'admin' | 'system';

type CaseTransitionContext = {
  actor: CaseActor;
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
  openCriticalKillCriteria?: number;
  hasFatalKillVerdict?: boolean;
  hasChallengedVerdict?: boolean;
  precedentOutcome?: PrecedentOutcome;
  editReason?: 'substantive_edit';
};

type TransitionResult = {
  allowed: boolean;
  reason?: string;
};

const TERMINAL_PRECEDENT_OUTCOMES = new Set<PrecedentOutcome>([
  'SHIPPED_ACTIVE',
  'SHIPPED_PIVOTED',
  'SHUTDOWN_CONFIRMED_KILL',
]);

const DISMISSIBLE_FROM = new Set<LifecycleState>(['FILED', 'EXAMINING', 'CHALLENGED', 'VIABLE']);

function isNonNegativeInteger(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

function normalizeNonNegativeInteger(value: number) {
  return isNonNegativeInteger(value) ? value : 0;
}

function deny(reason: string) {
  return { allowed: false, reason } satisfies TransitionResult;
}

function allow() {
  return { allowed: true } satisfies TransitionResult;
}

export function canTransitionCase(
  from: LifecycleState,
  to: LifecycleState,
  ctx: CaseTransitionContext,
) {
  const criticalKillCriteria = ctx.openCriticalKillCriteria ?? 0;

  if (
    !isNonNegativeInteger(ctx.verifiedExhibitCount) ||
    !isNonNegativeInteger(ctx.openCriticalEvidenceChallenges) ||
    !isNonNegativeInteger(criticalKillCriteria)
  ) {
    return deny('Transition context counts must be non-negative safe integers.');
  }

  if (from === to) {
    return deny('Case is already in the target lifecycle state.');
  }

  if (to === 'PRECEDENT') {
    if (ctx.actor !== 'system') {
      return deny('Only the system may transition a case to PRECEDENT.');
    }

    if (
      ctx.precedentOutcome === undefined ||
      !TERMINAL_PRECEDENT_OUTCOMES.has(ctx.precedentOutcome)
    ) {
      return deny('Only shipped or shutdown precedents transition a case to PRECEDENT.');
    }

    return allow();
  }

  if (from === 'PRECEDENT') {
    return deny('PRECEDENT cases cannot transition to another lifecycle state.');
  }

  if (to === 'DISMISSED' && DISMISSIBLE_FROM.has(from)) {
    if (ctx.actor === 'author' || ctx.actor === 'mod' || ctx.actor === 'admin') {
      return allow();
    }

    if (
      ctx.actor === 'system' &&
      ctx.hasFatalKillVerdict === true &&
      ctx.verifiedExhibitCount >= 1
    ) {
      return allow();
    }

    return deny(
      'System dismissal requires a fatal kill verdict and at least one verified exhibit.',
    );
  }

  if (from === 'FILED' && to === 'EXAMINING') {
    return ctx.actor === 'system'
      ? allow()
      : deny('Only the system may move a FILED case into EXAMINING.');
  }

  if ((from === 'FILED' || from === 'EXAMINING') && to === 'VIABLE') {
    if (ctx.actor !== 'system') {
      return deny('Only automated evaluation may promote a case to VIABLE.');
    }

    if (ctx.verifiedExhibitCount < 1) {
      return deny('At least one verified exhibit is required for VIABLE.');
    }

    if (ctx.openCriticalEvidenceChallenges > 0 || criticalKillCriteria > 0) {
      return deny(
        'Open critical evidence challenges or kill criteria prevent promotion to VIABLE.',
      );
    }

    return allow();
  }

  if ((from === 'FILED' || from === 'EXAMINING') && to === 'CHALLENGED') {
    return ctx.actor === 'system' || ctx.actor === 'mod' || ctx.actor === 'admin'
      ? allow()
      : deny('Authors cannot move a case to CHALLENGED.');
  }

  if (from === 'VIABLE' && to === 'EXAMINING') {
    if (
      ctx.editReason === 'substantive_edit' &&
      (ctx.actor === 'author' ||
        ctx.actor === 'mod' ||
        ctx.actor === 'admin' ||
        ctx.actor === 'system')
    ) {
      return allow();
    }

    if (ctx.actor === 'system' && ctx.verifiedExhibitCount === 0) {
      return allow();
    }

    return deny(
      'Only the system may return a VIABLE case to EXAMINING when no verified exhibits remain, or after a substantive edit.',
    );
  }

  if (from === 'VIABLE' && to === 'CHALLENGED') {
    if (ctx.actor !== 'system') {
      return deny('Only the system may move a VIABLE case to CHALLENGED.');
    }

    return ctx.openCriticalEvidenceChallenges >= 1 ||
      criticalKillCriteria >= 1 ||
      ctx.hasChallengedVerdict === true
      ? allow()
      : deny(
          'At least one open critical evidence challenge, open critical kill criterion, or challenged verdict is required.',
        );
  }

  if (from === 'CHALLENGED' && to === 'VIABLE') {
    if (ctx.actor !== 'system') {
      return deny('Only the system may promote a CHALLENGED case to VIABLE.');
    }

    if (ctx.verifiedExhibitCount < 1) {
      return deny('At least one verified exhibit is required for VIABLE.');
    }

    return ctx.openCriticalEvidenceChallenges === 0 && criticalKillCriteria === 0
      ? allow()
      : deny('All critical evidence challenges and kill criteria must be addressed first.');
  }

  if (from === 'DISMISSED' && to === 'EXAMINING') {
    return ctx.actor === 'mod' || ctx.actor === 'admin'
      ? allow()
      : deny('Only moderators or admins may reopen a DISMISSED case.');
  }

  return deny(`Transition from ${from} to ${to} is not permitted.`);
}

export function canTransitionChallengeStatus(
  from: ChallengeStatus,
  to: ChallengeStatus,
  ctx: { actor: ChallengeActor },
) {
  if (from === to) {
    return deny('Challenge is already in the target status.');
  }

  if (from === 'OPEN' && to === 'ADDRESSED') {
    if (ctx.actor === 'challenger' || ctx.actor === 'mod' || ctx.actor === 'admin') {
      return allow();
    }

    return deny('Only the challenger, a moderator, or an admin may mark a challenge ADDRESSED.');
  }

  if (from === 'OPEN' && to === 'CONFIRMED_FATAL') {
    if (ctx.actor === 'mod' || ctx.actor === 'admin' || ctx.actor === 'system') {
      return allow();
    }

    return deny('Only moderators, admins, or the evaluation system may confirm a fatal challenge.');
  }

  return deny(`Challenge transition from ${from} to ${to} is not permitted.`);
}

export function resolveNextStateAfterEvaluation(input: {
  currentState: LifecycleState;
  verdict: EvaluationVerdict;
  verifiedExhibitCount: number;
  openCriticalEvidenceChallenges: number;
  openCriticalKillCriteria: number;
}) {
  const { currentState, verdict } = input;

  if (currentState === 'PRECEDENT' || currentState === 'DISMISSED') {
    return currentState;
  }

  const verifiedCount = normalizeNonNegativeInteger(input.verifiedExhibitCount);
  const criticalEvidenceCount = normalizeNonNegativeInteger(input.openCriticalEvidenceChallenges);
  const criticalKillCount = normalizeNonNegativeInteger(input.openCriticalKillCriteria);

  if (verdict === 'FATAL_KILL' && verifiedCount >= 1) {
    return 'DISMISSED' satisfies LifecycleState;
  }

  if (criticalEvidenceCount > 0 || criticalKillCount > 0 || verdict === 'CHALLENGED') {
    return 'CHALLENGED' satisfies LifecycleState;
  }

  if (
    verdict === 'VIABLE' &&
    verifiedCount >= 1 &&
    criticalEvidenceCount === 0 &&
    criticalKillCount === 0
  ) {
    return 'VIABLE' satisfies LifecycleState;
  }

  if (currentState === 'CHALLENGED') {
    return 'CHALLENGED' satisfies LifecycleState;
  }

  if (currentState === 'VIABLE' && verifiedCount >= 1) {
    return 'VIABLE' satisfies LifecycleState;
  }

  return 'EXAMINING' satisfies LifecycleState;
}

export function resolveNextStateAfterPrecedent(
  currentState: LifecycleState,
  outcome: PrecedentOutcome,
) {
  if (TERMINAL_PRECEDENT_OUTCOMES.has(outcome)) {
    return 'PRECEDENT' satisfies LifecycleState;
  }

  return currentState;
}

export function resolveNextStateAfterChallenge(
  currentState: LifecycleState,
  challenges: ReadonlyArray<{
    basis: ChallengeBasis;
    severity: ChallengeSeverity;
    status: ChallengeStatus;
  }>,
  verifiedExhibitCount: number,
) {
  if (currentState === 'PRECEDENT' || currentState === 'DISMISSED') {
    return currentState;
  }

  const criticalEvidence = challenges.filter(
    (challenge) => challenge.basis === 'EVIDENCE' && challenge.severity === 'CRITICAL',
  );

  const fatalCriticalEvidenceCount = criticalEvidence.filter(
    (challenge) => challenge.status === 'CONFIRMED_FATAL',
  ).length;

  const blockingCriticalEvidenceCount = criticalEvidence.filter(
    (challenge) => challenge.status === 'OPEN' || challenge.status === 'CONFIRMED_FATAL',
  ).length;

  const verifiedCount = normalizeNonNegativeInteger(verifiedExhibitCount);

  if (fatalCriticalEvidenceCount > 0 && verifiedCount >= 1) {
    return 'DISMISSED' satisfies LifecycleState;
  }

  if (
    (currentState === 'VIABLE' || currentState === 'EXAMINING' || currentState === 'FILED') &&
    blockingCriticalEvidenceCount > 0
  ) {
    return 'CHALLENGED' satisfies LifecycleState;
  }

  if (currentState === 'CHALLENGED' && blockingCriticalEvidenceCount === 0 && verifiedCount >= 1) {
    return 'VIABLE' satisfies LifecycleState;
  }

  return currentState;
}
