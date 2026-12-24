import { describe, expect, it } from 'vite-plus/test';
import {
  canTransitionCase,
  canTransitionChallengeStatus,
  resolveNextStateAfterChallenge,
  resolveNextStateAfterEvaluation,
  resolveNextStateAfterPrecedent,
} from './lifecycle.ts';

describe('lifecycle state machine', () => {
  it('rejects author self-promotion from EXAMINING or CHALLENGED to VIABLE', () => {
    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'author',
        verifiedExhibitCount: 2,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('CHALLENGED', 'VIABLE', {
        actor: 'author',
        verifiedExhibitCount: 2,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);
  });

  it('allows system promotion to VIABLE only with verified exhibit and no open critical evidence challenges', () => {
    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(true);

    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 0,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 1,
      }).allowed,
    ).toBe(false);
  });

  it('allows author voluntary dismissal from VIABLE and FILED', () => {
    expect(
      canTransitionCase('VIABLE', 'DISMISSED', {
        actor: 'author',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(true);

    expect(
      canTransitionCase('FILED', 'DISMISSED', {
        actor: 'author',
        verifiedExhibitCount: 0,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(true);
  });

  it('allows only mod or admin to reopen DISMISSED cases to EXAMINING', () => {
    expect(
      canTransitionCase('DISMISSED', 'EXAMINING', {
        actor: 'mod',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(true);

    expect(
      canTransitionCase('DISMISSED', 'EXAMINING', {
        actor: 'admin',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(true);

    expect(
      canTransitionCase('DISMISSED', 'EXAMINING', {
        actor: 'author',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);
  });

  it('rejects non-finite numeric counts in case transition context', () => {
    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: Number.NaN,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('CHALLENGED', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: Number.POSITIVE_INFINITY,
      }).allowed,
    ).toBe(false);
  });

  it('rejects case author resolving another user challenge to ADDRESSED, allows challenger and mod', () => {
    expect(canTransitionChallengeStatus('OPEN', 'ADDRESSED', { actor: 'author' }).allowed).toBe(
      false,
    );

    expect(canTransitionChallengeStatus('OPEN', 'ADDRESSED', { actor: 'challenger' }).allowed).toBe(
      true,
    );

    expect(canTransitionChallengeStatus('OPEN', 'ADDRESSED', { actor: 'mod' }).allowed).toBe(true);

    expect(
      canTransitionChallengeStatus('OPEN', 'CONFIRMED_FATAL', { actor: 'challenger' }).allowed,
    ).toBe(false);

    expect(canTransitionChallengeStatus('OPEN', 'CONFIRMED_FATAL', { actor: 'mod' }).allowed).toBe(
      true,
    );
  });

  it('moves VIABLE to CHALLENGED only for EVIDENCE critical challenges, not HYPOTHESIS', () => {
    expect(
      resolveNextStateAfterChallenge(
        'VIABLE',
        [{ basis: 'HYPOTHESIS', severity: 'CRITICAL', status: 'OPEN' }],
        1,
      ),
    ).toBe('VIABLE');

    expect(
      resolveNextStateAfterChallenge(
        'VIABLE',
        [{ basis: 'EVIDENCE', severity: 'CRITICAL', status: 'OPEN' }],
        1,
      ),
    ).toBe('CHALLENGED');

    expect(
      resolveNextStateAfterChallenge(
        'CHALLENGED',
        [{ basis: 'EVIDENCE', severity: 'CRITICAL', status: 'ADDRESSED' }],
        1,
      ),
    ).toBe('VIABLE');
  });

  it('resolves evaluation outcomes without bypassing verified exhibit gates', () => {
    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'FILED',
        verdict: 'VIABLE',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0,
      }),
    ).toBe('VIABLE');

    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'EXAMINING',
        verdict: 'VIABLE',
        verifiedExhibitCount: 0,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0,
      }),
    ).toBe('EXAMINING');

    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'EXAMINING',
        verdict: 'FATAL_KILL',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 1,
      }),
    ).toBe('DISMISSED');

    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'FILED',
        verdict: 'NEEDS_EVIDENCE',
        verifiedExhibitCount: 0,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0,
      }),
    ).toBe('EXAMINING');
  });

  it('does not force PRECEDENT for IN_PROGRESS precedents, forces it for terminal outcomes', () => {
    expect(resolveNextStateAfterPrecedent('VIABLE', 'IN_PROGRESS')).toBe('VIABLE');
    expect(resolveNextStateAfterPrecedent('VIABLE', 'SHIPPED_ACTIVE')).toBe('PRECEDENT');
    expect(resolveNextStateAfterPrecedent('CHALLENGED', 'SHIPPED_PIVOTED')).toBe('PRECEDENT');

    expect(resolveNextStateAfterPrecedent('DISMISSED', 'SHUTDOWN_CONFIRMED_KILL')).toBe(
      'PRECEDENT',
    );
  });

  it('blocks CHALLENGED -> VIABLE when a critical EVIDENCE challenge is CONFIRMED_FATAL', () => {
    expect(
      resolveNextStateAfterChallenge(
        'CHALLENGED',
        [{ basis: 'EVIDENCE', severity: 'CRITICAL', status: 'CONFIRMED_FATAL' }],
        1,
      ),
    ).toBe('DISMISSED');

    expect(
      resolveNextStateAfterChallenge(
        'CHALLENGED',
        [{ basis: 'EVIDENCE', severity: 'CRITICAL', status: 'CONFIRMED_FATAL' }],
        0,
      ),
    ).toBe('CHALLENGED');

    expect(
      resolveNextStateAfterChallenge(
        'VIABLE',
        [{ basis: 'EVIDENCE', severity: 'CRITICAL', status: 'CONFIRMED_FATAL' }],
        1,
      ),
    ).toBe('DISMISSED');
  });

  it('dismisses VIABLE and CHALLENGED cases on FATAL_KILL evaluation with verified exhibits', () => {
    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'VIABLE',
        verdict: 'FATAL_KILL',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 1,
      }),
    ).toBe('DISMISSED');

    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'CHALLENGED',
        verdict: 'FATAL_KILL',
        verifiedExhibitCount: 2,
        openCriticalEvidenceChallenges: 1,
        openCriticalKillCriteria: 1,
      }),
    ).toBe('DISMISSED');
  });

  it('keeps canTransitionCase aligned with every output of resolveNextStateAfterEvaluation', () => {
    const states = [
      'FILED',
      'EXAMINING',
      'VIABLE',
      'CHALLENGED',
      'DISMISSED',
      'PRECEDENT',
    ] as const;

    const verdicts = ['VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE'] as const;
    const counts = [0, 1] as const;

    for (const currentState of states) {
      for (const verdict of verdicts) {
        for (const verifiedExhibitCount of counts) {
          for (const openCriticalEvidenceChallenges of counts) {
            for (const openCriticalKillCriteria of counts) {
              const nextState = resolveNextStateAfterEvaluation({
                currentState,
                verdict,
                verifiedExhibitCount,
                openCriticalEvidenceChallenges,
                openCriticalKillCriteria,
              });

              const check =
                nextState === currentState
                  ? { allowed: true }
                  : canTransitionCase(currentState, nextState, {
                      actor: 'system',
                      verifiedExhibitCount,
                      openCriticalEvidenceChallenges,
                      openCriticalKillCriteria,
                      hasFatalKillVerdict: verdict === 'FATAL_KILL',
                      hasChallengedVerdict: verdict === 'CHALLENGED',
                    });

              expect(
                check.allowed,
                `${currentState} -> ${nextState} (verdict=${verdict}, exh=${verifiedExhibitCount}, ev=${openCriticalEvidenceChallenges}, kc=${openCriticalKillCriteria})`,
              ).toBe(true);
            }
          }
        }
      }
    }
  });

  it('validates openCriticalKillCriteria explicitly and rejects fractional transition counts', () => {
    expect(
      canTransitionCase('VIABLE', 'CHALLENGED', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 1,
        hasChallengedVerdict: false,
      }).allowed,
    ).toBe(true);

    expect(
      canTransitionCase('VIABLE', 'CHALLENGED', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0,
        hasChallengedVerdict: false,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('CHALLENGED', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 1,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('EXAMINING', 'VIABLE', {
        actor: 'system',
        verifiedExhibitCount: 0.5,
        openCriticalEvidenceChallenges: 0,
      }).allowed,
    ).toBe(false);

    expect(
      canTransitionCase('VIABLE', 'CHALLENGED', {
        actor: 'system',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0.5,
      }).allowed,
    ).toBe(false);

    expect(
      resolveNextStateAfterEvaluation({
        currentState: 'VIABLE',
        verdict: 'VIABLE',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        openCriticalKillCriteria: 0.5,
      }),
    ).toBe('VIABLE');
  });

  it('allows VIABLE -> EXAMINING on substantive_edit for any valid actor, rejects without editReason when exhibits exist, and blocks DISMISSED/PRECEDENT', () => {
    for (const actor of ['author', 'mod', 'admin', 'system'] as const) {
      expect(
        canTransitionCase('VIABLE', 'EXAMINING', {
          actor,
          verifiedExhibitCount: 2,
          openCriticalEvidenceChallenges: 0,
          editReason: 'substantive_edit',
        }).allowed,
      ).toBe(true);
    }

    for (const actor of ['author', 'mod', 'admin', 'system'] as const) {
      expect(
        canTransitionCase('VIABLE', 'EXAMINING', {
          actor,
          verifiedExhibitCount: 1,
          openCriticalEvidenceChallenges: 0,
        }).allowed,
      ).toBe(false);
    }

    expect(
      canTransitionCase('DISMISSED', 'EXAMINING', {
        actor: 'author',
        verifiedExhibitCount: 1,
        openCriticalEvidenceChallenges: 0,
        editReason: 'substantive_edit',
      }).allowed,
    ).toBe(false);

    for (const actor of ['author', 'mod', 'admin', 'system'] as const) {
      expect(
        canTransitionCase('PRECEDENT', 'EXAMINING', {
          actor,
          verifiedExhibitCount: 1,
          openCriticalEvidenceChallenges: 0,
          editReason: 'substantive_edit',
        }).allowed,
      ).toBe(false);
    }
  });
});
