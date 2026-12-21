import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { compileEvaluationToOpenUI } from '../../lib/openui-spec.ts';
import { DocketOpenUIRenderer } from './docket-library.tsx';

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
});
