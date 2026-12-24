import { describe, expect, it } from 'vite-plus/test';
import { formatCaseExportMarkdown } from './export-markdown.ts';
import type { CaseExport } from './schemas.ts';

function buildFixture(overrides?: Partial<CaseExport>) {
  return {
    schemaVersion: '1.1.0',
    license: 'CC-BY-SA-4.0',
    attributionNote:
      'Original case structure and analysis are licensed under CC BY-SA 4.0. Third-party exhibit excerpts remain owned by their respective authors.',
    id: 'case_001',
    slug: 'fx-invoice-reconciler',
    title: 'Multi-currency invoice reconciler CLI',
    oneLiner: 'Matches PDF vendor invoices to bank CSV exports with FX tolerance.',
    targetPersona: 'Solo consultants billing in USD, EUR, and GBP',
    category: 'devtools',
    lifecycleState: 'DISMISSED',
    qualityTier: 'PRECEDENT_BACKED',
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-03T12:00:00.000Z',
    editedAt: '2026-04-02T08:00:00.000Z',
    dismissReason: 'Incumbent bookkeeping suite added native FX drift tolerances.',
    voteScore: 5,
    scores: {
      composite: 64,
      evidenceStrength: 70,
      marketSignal: 66,
      executionMoat: 45,
      survivalRisk: 35,
      heatScore: 145.5,
    },
    exhibits: [
      {
        id: 'exh_001',
        signalType: 'USER_COMPLAINT',
        sourceUrl: 'https://github.com/example/ledger/issues/10',
        excerptText: 'Teams spend 4 hours weekly reconciling | FX rounding drift.',
        snapshotSha256: '295008c065095a08b0287779988bc8d460c041d0ebbf2b1652e0324373860d35',
        httpStatus: 200,
        verificationStatus: 'VERIFIED',
        excerptMatchStatus: 'EXACT',
        capturedAt: '2026-04-01T10:05:00.000Z',
        verifiedAt: '2026-04-01T10:06:00.000Z',
      },
    ],
    challenges: [
      {
        id: 'chl_001',
        basis: 'EVIDENCE',
        riskCode: 'SWITCHING_FRICTION',
        severity: 'CRITICAL',
        rationale: 'Users rarely leave existing bookkeeping suites.',
        linkedExhibitIds: ['exh_001'],
        status: 'OPEN',
        createdAt: '2026-04-01T14:00:00.000Z',
      },
    ],
    evaluations: [
      {
        id: 'eval_001',
        panelRole: 'INTAKE_TRIAGE',
        verdict: 'CHALLENGED',
        summary: 'Real pain point, unresolved switching cost.',
        scores: {
          evidenceStrength: 70,
          marketSignal: 66,
          executionMoat: 45,
          survivalRisk: 35,
          composite: 64,
        },
        killCriteria: [
          {
            code: 'KC_EXPORT',
            severity: 'CRITICAL',
            statement: 'Accountants reject standalone reconciliation CSV output.',
            status: 'OPEN',
          },
        ],
        evidenceLedger: [
          {
            tier: 'VERIFIED_FACT',
            claim: 'Users report 4 hours weekly spent on FX rounding.',
            linkedExhibitIds: ['exh_001'],
          },
        ],
        createdAt: '2026-04-02T10:00:00.000Z',
      },
    ],
    precedents: [
      {
        id: 'prc_001',
        name: 'LedgerSync CLI',
        repoUrl: 'https://github.com/example/ledgersync',
        outcome: 'SHUTDOWN_CONFIRMED_KILL',
        verificationStatus: 'VERIFIED',
        summary: 'Shut down after incumbent shipped native FX drift matching.',
        createdAt: '2026-04-03T11:00:00.000Z',
      },
    ],
    ...overrides,
  } satisfies CaseExport;
}

describe('formatCaseExportMarkdown', () => {
  it('renders title, lifecycle state, dismissReason, scores table, exhibits with match status, challenges, evaluations, precedents, and CC BY-SA 4.0 footer', () => {
    const md = formatCaseExportMarkdown(buildFixture());

    expect(md).toContain('# Multi-currency invoice reconciler CLI');
    expect(md).toContain('DISMISSED');
    expect(md).toContain('PRECEDENT_BACKED');
    expect(md).toContain('Incumbent bookkeeping suite added native FX drift tolerances.');
    expect(md).toContain('2026-04-02T08:00:00.000Z');
    expect(md).toContain('| Composite | 64 |');
    expect(md).toContain('| Evidence Strength | 70 |');
    expect(md).toContain('| Market Signal | 66 |');
    expect(md).toContain('| Execution Moat | 45 |');
    expect(md).toContain('| Survival Risk | 35 |');
    expect(md).toContain('| Heat Score | 145.5 |');
    expect(md).toContain('exh_001');
    expect(md).toContain('EXACT');
    expect(md).toContain('https://github.com/example/ledger/issues/10');
    expect(md).toContain('chl_001');
    expect(md).toContain('SWITCHING_FRICTION');
    expect(md).toContain('eval_001');
    expect(md).toContain('INTAKE_TRIAGE');
    expect(md).toContain('KC_EXPORT');
    expect(md).toContain('prc_001');
    expect(md).toContain('LedgerSync CLI');
    expect(md).toContain('SHUTDOWN_CONFIRMED_KILL');
    expect(md).toContain('VERIFIED');
    expect(md).toContain('CC BY-SA 4.0');
  });

  it('omits dismiss reason line when absent and handles v1.0.0 optional fields gracefully', () => {
    const md = formatCaseExportMarkdown(
      buildFixture({
        schemaVersion: '1.0.0',
        lifecycleState: 'VIABLE',
        dismissReason: undefined,
        editedAt: undefined,
        exhibits: [
          {
            id: 'exh_002',
            signalType: 'OPEN_ISSUE',
            sourceUrl: 'https://github.com/example/repo/issues/2',
            excerptText: 'Clean quote text',
            snapshotSha256: '295008c065095a08b0287779988bc8d460c041d0ebbf2b1652e0324373860d35',
            httpStatus: 200,
            verificationStatus: 'VERIFIED',
            capturedAt: '2026-04-01T10:05:00.000Z',
            verifiedAt: null,
          },
        ],
        challenges: [],
        evaluations: [],
        precedents: [],
      }),
    );

    expect(md).not.toContain('Dismiss Reason');
    expect(md).toContain('VIABLE');
    expect(md).toContain('exh_002');
    expect(md).toContain('UNCHECKED');
    expect(md).toContain('CC BY-SA 4.0');
    expect(md).toContain('None recorded.');
  });
});
