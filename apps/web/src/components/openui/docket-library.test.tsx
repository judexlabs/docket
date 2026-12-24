import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { compileDraftCritiqueToOpenUI } from '../../lib/draft-critique.ts';
import { compileEvaluationToOpenUI } from '../../lib/openui-spec.ts';
import { DocketOpenUIActionsProvider, DocketOpenUIRenderer } from './docket-library.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('DocketOpenUIRenderer', () => {
  it('renders all six evaluation blocks and omits unsafe non-http exhibit URLs', async () => {
    const spec = compileEvaluationToOpenUI({
      panelRole: 'INTAKE_TRIAGE',
      verdict: 'CHALLENGED',
      summary: 'Manual workflow pain is verified, but channel distribution remains open.',
      scores: {
        evidenceStrength: 42,
        marketSignal: 56,
        executionMoat: 38,
        survivalRisk: 64,
        composite: 43,
      },
      killCriteria: [
        {
          code: 'DISTRIBUTION_PROOF',
          severity: 'HIGH',
          statement: 'Verify organic acquisition before scaling implementation.',
          status: 'OPEN',
        },
      ],
      evidenceLedger: [
        {
          tier: 'INFERENCE',
          claim: 'Verified complaint cites weekly detention fee drift.',
          linkedExhibitIds: ['exh_safe_01', 'exh_bad_url'],
        },
      ],
      exhibits: [
        {
          id: 'exh_safe_01',
          signalType: 'USER_COMPLAINT',
          sourceUrl: 'https://example.com/evidence/freight',
          excerptText: 'Four hours weekly checking carrier detention invoices.',
          verificationStatus: 'VERIFIED',
        },
        {
          id: 'exh_bad_url',
          signalType: 'OTHER',
          sourceUrl: 'javascript:alert(1)',
          excerptText: 'Unsafe link scheme must never render as href.',
          verificationStatus: 'UNVERIFIED',
        },
      ],
      nextExperiment: {
        title: 'Audit 5 redacted invoices',
        hypothesis: 'Brokers share redacted PDFs when offered manual reconciliation.',
        successMetric: '3+ brokers send redacted PDFs.',
        falsificationThreshold: 'Fewer than 2 brokers respond after 20 notes.',
      },
      modelId: 'docket-heuristic-v1',
      degradedReason: 'NO_API_KEY',
    });

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<DocketOpenUIRenderer spec={spec} />);
    });

    const text = container.textContent ?? '';

    expect(text).toContain('CHALLENGED');
    expect(text).toContain('INTAKE_TRIAGE');
    expect(text).toContain('Fallback: NO_API_KEY');
    expect(text).toContain('Score Breakdown');
    expect(text).toContain('Kill Criteria');
    expect(text).toContain('DISTRIBUTION_PROOF');
    expect(text).toContain('Evidence Ledger');
    expect(text).toContain('exh_safe_01');
    expect(text).toContain('Next Falsification Experiment: Audit 5 redacted invoices');
    expect(text).toContain('Source URL omitted');

    const links = Array.from(container.querySelectorAll('a'));

    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('https://example.com/evidence/freight');
    expect(container.innerHTML.toLowerCase()).not.toContain('javascript:');

    await act(async () => {
      root.unmount();
    });
  });

  it('renders legacy seeded JSON specs with version 1.0.0 and blocks array', async () => {
    const legacySpec = JSON.stringify({
      version: '1.0.0',
      blocks: [
        {
          type: 'VerdictBanner',
          verdict: 'VIABLE',
          summary: 'Seeded case evaluation summary.',
        },
        {
          type: 'ScoreBreakdown',
          scores: {
            evidenceStrength: 60,
            marketSignal: 65,
            executionMoat: 50,
            survivalRisk: 40,
            composite: 59,
          },
        },
        {
          type: 'KillCriteriaList',
          items: [
            {
              code: 'SEED_GATE',
              severity: 'MEDIUM',
              statement: 'Re-verify pricing quarterly.',
              status: 'OPEN',
            },
          ],
        },
        {
          type: 'EvidenceLedgerTable',
          entries: [
            {
              tier: 'UNSUPPORTED',
              claim: 'Pricing sensitivity has not yet been tested.',
              linkedExhibitIds: [],
            },
          ],
        },
      ],
    });

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<DocketOpenUIRenderer response={legacySpec} />);
    });

    expect(container.textContent).toContain('VIABLE');
    expect(container.textContent).toContain('Seeded case evaluation summary.');
    expect(container.textContent).toContain('SEED_GATE');

    await act(async () => {
      root.unmount();
    });
  });

  it('renders DraftReadinessCard cleanly without ScoreBreakdown', async () => {
    const spec = compileDraftCritiqueToOpenUI({
      critique: {
        readiness: 'NEEDS_EVIDENCE',
        summary: 'Problem framing is clear, but no verified primary signal is attached.',
        missingSignals: ['Verified user complaint from an independent forum'],
        weakAssumptions: ['Buyers will share redacted PDFs during initial outreach'],
        suggestedSearchQueries: ['"freight broker" detention fee spreadsheet'],
        nextExperiment: {
          title: 'Locate 2 verified complaints',
          hypothesis: 'Brokers complain publicly about detention billing errors.',
          successMetric: '2 public threads with verbatim pain quotes.',
          falsificationThreshold: 'Zero public threads found after 10 targeted searches.',
        },
      },
      modelId: 'docket-heuristic-v1',
      degradedReason: 'NO_API_KEY',
    });

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<DocketOpenUIRenderer spec={spec} />);
    });

    const text = container.textContent ?? '';

    expect(text).toContain('NEEDS_EVIDENCE');
    expect(text).toContain('Fallback: NO_API_KEY');
    expect(text).toContain('Problem framing is clear');
    expect(text).toContain('Verified user complaint from an independent forum');
    expect(text).toContain('Buyers will share redacted PDFs during initial outreach');
    expect(text).toContain('"freight broker" detention fee spreadsheet');
    expect(text).toContain('Next Falsification Experiment: Locate 2 verified complaints');
    expect(text).not.toContain('Score Breakdown');

    await act(async () => {
      root.unmount();
    });
  });

  it('invokes onPromoteKillCriterion and onFocusExhibit callbacks from DocketOpenUIActionsProvider', async () => {
    const promoted: Array<{ code: string; severity: string; statement: string; status: string }> =
      [];

    const focused: string[] = [];

    const spec = compileEvaluationToOpenUI({
      panelRole: 'INTAKE_TRIAGE',
      verdict: 'CHALLENGED',
      summary: 'Evidence exists but distribution risk remains critical.',
      scores: {
        evidenceStrength: 55,
        marketSignal: 50,
        executionMoat: 42,
        survivalRisk: 68,
        composite: 45,
      },
      killCriteria: [
        {
          code: 'CHANNEL_GATEKEEPER',
          severity: 'CRITICAL',
          statement: 'Reliance on one platform API risks sudden shutdown.',
          status: 'OPEN',
        },
      ],
      evidenceLedger: [
        {
          tier: 'VERIFIED_FACT',
          claim: 'Platform policy thread confirms deprecation risk.',
          linkedExhibitIds: ['exh_focus_01'],
        },
      ],
      exhibits: [
        {
          id: 'exh_focus_01',
          signalType: 'USER_COMPLAINT',
          sourceUrl: 'https://example.com/policy-thread',
          excerptText: 'API access deprecated with 30-day notice.',
          verificationStatus: 'VERIFIED',
        },
      ],
      modelId: 'docket-heuristic-v1',
      degradedReason: null,
    });

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(
        <DocketOpenUIActionsProvider
          value={{
            onPromoteKillCriterion: (item) => promoted.push(item),
            onFocusExhibit: (id) => focused.push(id),
          }}
        >
          <DocketOpenUIRenderer spec={spec} />
        </DocketOpenUIActionsProvider>,
      );
    });

    const challengeButton = Array.from(container.querySelectorAll('button')).find(
      (btn) => (btn.textContent ?? '').trim() === 'File as Challenge',
    );

    expect(challengeButton).toBeDefined();

    await act(async () => {
      challengeButton?.click();
    });

    expect(promoted).toEqual([
      {
        code: 'CHANNEL_GATEKEEPER',
        severity: 'CRITICAL',
        statement: 'Reliance on one platform API risks sudden shutdown.',
        status: 'OPEN',
      },
    ]);

    const exhibitButton = Array.from(container.querySelectorAll('button')).find(
      (btn) => (btn.textContent ?? '').trim() === 'exh_focus_01',
    );

    expect(exhibitButton).toBeDefined();

    await act(async () => {
      exhibitButton?.click();
    });

    expect(focused).toEqual(['exh_focus_01']);

    await act(async () => {
      root.unmount();
    });
  });
});
