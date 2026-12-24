import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { AiPanelSection } from './ai-panel-section.tsx';
import { CaseCard } from './case-card.tsx';
import { ChallengeList } from './challenge-list.tsx';
import { CommentThread } from './comment-thread.tsx';
import { ExhibitList } from './exhibit-list.tsx';
import { PrecedentList } from './precedent-list.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function renderWithRouter(node: React.ReactNode) {
  const rootRoute = createRootRoute({ component: () => <>{node}</> });

  const caseRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/cases/$slug',
    component: () => <div>Case detail</div>,
  });

  const userRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/u/$handle',
    component: () => <div>User profile</div>,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([caseRoute, userRoute]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  const container = document.createElement('div');

  document.body.appendChild(container);

  const root = createRoot(container);

  await act(async () => {
    await router.load();

    root.render(<RouterProvider router={router} />);
  });

  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
    },
  };
}

describe('Phase 1 trust and attribution UI', () => {
  const hashA = 'a1b2c3d4e5f60000111122223333444455556666777788889999aaaabbbbcccc';
  const hashB = 'deadbeef12340000111122223333444455556666777788889999aaaabbbbcccc';
  const hashC = '0123456789ab0000111122223333444455556666777788889999aaaabbbbcccc';

  it('CaseCard shows dismissReason excerpt on DISMISSED cases and links @authorHandle', async () => {
    const view = await renderWithRouter(
      <CaseCard
        item={{
          id: 'case_01',
          slug: 'freight-detention-ledger',
          title: 'Automated freight detention reconciliation ledger',
          oneLiner: 'Matches warehouse gate logs against carrier detention invoices automatically.',
          targetPersona: 'Independent freight brokers',
          category: 'workflow',
          lifecycleState: 'DISMISSED',
          qualityTier: 'STRESS_TESTED',
          scoreComposite: 71,
          scoreEvidence: 76,
          scoreMarket: 68,
          scoreMoat: 64,
          scoreRisk: 24,
          heatScore: 14.2,
          exhibitCount: 2,
          verifiedExhibitCount: 2,
          challengeCount: 1,
          commentCount: 3,
          precedentCount: 0,
          voteScore: 12,
          dismissReason: 'Incumbent ERP added free reconciliation.',
          createdAt: Date.UTC(2026, 11, 20),
          authorHandle: 'maya',
        }}
      />,
    );

    const text = view.container.textContent ?? '';

    expect(text).toContain('DISMISSED');
    expect(text).toContain('Incumbent ERP added free reconciliation.');
    expect(view.container.querySelector('a[href="/u/maya"]')?.textContent).toBe('@maya');

    await view.unmount();
  });

  it('ExhibitList renders excerptMatchStatus badges, verificationNote, author link, and mismatch preview toggle', async () => {
    const view = await renderWithRouter(
      <ExhibitList
        exhibits={[
          {
            id: 'exh_exact',
            signalType: 'USER_COMPLAINT',
            sourceUrl: 'https://example.com/exact',
            excerptText: 'Exact quote found on page.',
            snapshotSha256: hashA,
            httpStatus: 200,
            verificationStatus: 'VERIFIED',
            excerptMatchStatus: 'EXACT',
            authorHandle: 'maya',
            capturedAt: Date.UTC(2026, 11, 18),
            verifiedAt: Date.UTC(2026, 11, 19),
          },
          {
            id: 'exh_partial',
            signalType: 'FIELD_DATA',
            sourceUrl: 'https://example.com/partial',
            excerptText: 'Partial quote from thread.',
            snapshotSha256: hashB,
            httpStatus: 200,
            verificationStatus: 'VERIFIED',
            excerptMatchStatus: 'PARTIAL',
            verificationNote: 'MOD_OVERRIDE',
            capturedAt: Date.UTC(2026, 11, 19),
            verifiedAt: Date.UTC(2026, 11, 19),
          },
          {
            id: 'exh_mismatch',
            signalType: 'COMPETITOR_PRICING',
            sourceUrl: 'https://example.com/mismatch',
            excerptText: 'Claimed pricing is $99/seat.',
            snapshotSha256: hashC,
            httpStatus: 200,
            verificationStatus: 'UNVERIFIED',
            excerptMatchStatus: 'MISMATCH',
            verificationNote: 'EXCERPT_MISMATCH',
            fetchedPreview: 'Actual pricing listed on site is $19/seat.',
            capturedAt: Date.UTC(2026, 11, 20),
            verifiedAt: null,
          },
        ]}
        canVerify={false}
      />,
    );

    const text = view.container.textContent ?? '';

    expect(text).toContain('EXACT');
    expect(text).toContain('PARTIAL');
    expect(text).toContain('MISMATCH');
    expect(text).toContain('MOD_OVERRIDE');
    expect(text).toContain('EXCERPT_MISMATCH');
    expect(view.container.querySelector('a[href="/u/maya"]')?.textContent).toBe('@maya');
    expect(text).not.toContain('Actual pricing listed on site is $19/seat.');

    const btn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').toLowerCase().includes('compare'),
    );

    expect(btn?.getAttribute('aria-expanded')).toBe('false');

    await act(async () => {
      btn?.click();
    });

    expect(btn?.getAttribute('aria-expanded')).toBe('true');

    expect(view.container.textContent ?? '').toContain(
      'Actual pricing listed on site is $19/seat.',
    );

    await view.unmount();
  });

  it('ChallengeList links @authorHandle when present', async () => {
    const view = await renderWithRouter(
      <ChallengeList
        challenges={[
          {
            id: 'chl_1',
            authorId: 'u_claire',
            authorHandle: 'claire',
            basis: 'HYPOTHESIS',
            riskCode: 'PRICING_CEILING',
            severity: 'MEDIUM',
            rationale: 'Buyers may cap spend below minimum seat price.',
            linkedExhibitIdsJson: '[]',
            status: 'OPEN',
            createdAt: Date.UTC(2026, 11, 21),
          },
        ]}
        viewerId={null}
        viewerRole={null}
      />,
    );

    expect(view.container.querySelector('a[href="/u/claire"]')?.textContent).toBe('@claire');

    await view.unmount();
  });

  it('CommentThread renders @authorHandle links and gates Hide button on canModerate', async () => {
    const comments = [
      {
        id: 'cmt_111122223333',
        parentId: null,
        authorId: 'u_alice',
        authorHandle: 'alice',
        bodyJson: JSON.stringify({
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Top-level note.' }] }],
        }),
        bodyText: 'Top-level note.',
        createdAt: Date.UTC(2026, 11, 20),
      },
      {
        id: 'cmt_444455556666',
        parentId: 'cmt_111122223333',
        authorId: 'u_bob',
        authorHandle: 'bob',
        bodyJson: JSON.stringify({
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Reply note.' }] }],
        }),
        bodyText: 'Reply note.',
        createdAt: Date.UTC(2026, 11, 21),
      },
    ];

    const viewer = await renderWithRouter(
      <CommentThread
        comments={comments}
        canComment={false}
        canModerate={false}
        onAddComment={async () => undefined}
        onHideComment={async () => undefined}
      />,
    );

    const text = viewer.container.textContent ?? '';

    expect(text).toContain('@alice');
    expect(text).toContain('@bob');
    expect(text).not.toContain('Note cmt_111122');
    expect(viewer.container.querySelector('a[href="/u/alice"]')).not.toBeNull();
    expect(viewer.container.querySelector('a[href="/u/bob"]')).not.toBeNull();

    expect(
      Array.from(viewer.container.querySelectorAll('button')).map((b) =>
        (b.textContent ?? '').trim(),
      ),
    ).not.toContain('Hide');

    await viewer.unmount();

    const hiddenIds: string[] = [];

    const mod = await renderWithRouter(
      <CommentThread
        comments={[comments[0]!]}
        canComment={false}
        canModerate
        onAddComment={async () => undefined}
        onHideComment={async (id) => {
          hiddenIds.push(id);
        }}
      />,
    );

    const hideBtn = Array.from(mod.container.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === 'Hide',
    );

    expect(hideBtn).toBeDefined();

    await act(async () => {
      hideBtn?.click();
    });

    expect(hiddenIds).toEqual(['cmt_111122223333']);

    await mod.unmount();
  });

  it('PrecedentList renders PENDING VERIFICATION / REJECTED badges, author links, and moderator verification copy', async () => {
    const empty = await renderWithRouter(<PrecedentList precedents={[]} />);

    expect((empty.container.textContent ?? '').toLowerCase()).toContain('moderator verification');

    await empty.unmount();

    const view = await renderWithRouter(
      <PrecedentList
        precedents={[
          {
            id: 'prc_1',
            name: 'Pending Ship',
            repoUrl: 'https://github.com/example/pending',
            liveUrl: null,
            outcome: 'SHIPPED_ACTIVE',
            summary: 'Early pilot launched.',
            verificationStatus: 'PENDING',
            authorHandle: 'maya',
            createdAt: Date.UTC(2026, 11, 20),
          },
          {
            id: 'prc_2',
            name: 'Rejected Entry',
            repoUrl: null,
            liveUrl: null,
            outcome: 'SHUTDOWN_CONFIRMED_KILL',
            summary: 'Unconfirmed shutdown.',
            verificationStatus: 'REJECTED',
            authorHandle: 'devon',
            createdAt: Date.UTC(2026, 11, 21),
          },
        ]}
      />,
    );

    const text = view.container.textContent ?? '';

    expect(text).toContain('PENDING VERIFICATION');
    expect(text).toContain('REJECTED');
    expect(view.container.querySelector('a[href="/u/maya"]')?.textContent).toBe('@maya');
    expect(view.container.querySelector('a[href="/u/devon"]')?.textContent).toBe('@devon');

    await view.unmount();
  });

  it('AiPanelSection renders Outdated (edited) badge only when caseEditedAt > evaluation.createdAt', async () => {
    const sampleEval = {
      id: 'eval_1',
      panelRole: 'INTAKE_TRIAGE',
      modelId: 'docket-heuristic-v1',
      verdict: 'NEEDS_EVIDENCE',
      summary: 'Attach verified evidence first.',
      openuiSpec: JSON.stringify({
        version: '1.0.0',
        blocks: [
          {
            type: 'VerdictBanner',
            verdict: 'NEEDS_EVIDENCE',
            role: 'INTAKE_TRIAGE',
            composite: 35,
            summary: 'Attach verified evidence first.',
          },
        ],
        openuiLang: 'root = EvaluationReport([b0])',
      }),
      createdAt: Date.UTC(2026, 11, 20),
    };

    const outdated = await renderWithRouter(
      <AiPanelSection
        caseId="case_1"
        evaluations={[sampleEval]}
        caseEditedAt={Date.UTC(2026, 11, 22)}
        canRunAi={false}
        onTriggerEvaluation={async () => undefined}
      />,
    );

    expect(outdated.container.textContent ?? '').toContain('Outdated (edited)');

    await outdated.unmount();

    const fresh = await renderWithRouter(
      <AiPanelSection
        caseId="case_1"
        evaluations={[sampleEval]}
        caseEditedAt={Date.UTC(2026, 11, 19)}
        canRunAi={false}
        onTriggerEvaluation={async () => undefined}
      />,
    );

    expect(fresh.container.textContent ?? '').not.toContain('Outdated (edited)');

    await fresh.unmount();
  });

  it('ChallengeList applies each prefillChallenge.key only once across re-renders and new onAddChallenge refs', async () => {
    let updateProps: ((next: { key: number; riskCode: string; rationale: string }) => void) | null =
      null;

    let forceParentRender: (() => void) | null = null;

    function Wrapper() {
      const [prefill, setPrefill] = useState({
        key: 1,
        riskCode: 'CHANNEL_RISK',
        rationale: 'Single platform API risk.',
      });

      const [, setTick] = useState(0);

      updateProps = setPrefill;

      forceParentRender = () => setTick((t) => t + 1);

      return (
        <ChallengeList
          challenges={[]}
          viewerId="usr_1"
          viewerRole="user"
          prefillChallenge={{
            key: prefill.key,
            riskCode: prefill.riskCode,
            severity: 'CRITICAL',
            rationale: prefill.rationale,
          }}
          onAddChallenge={async () => undefined}
        />
      );
    }

    const view = await renderWithRouter(<Wrapper />);

    const riskInput = view.container.querySelector(
      'input[aria-label="Challenge risk code"]',
    ) as HTMLInputElement | null;

    const rationaleInput = view.container.querySelector(
      'textarea[aria-label="Challenge rationale"]',
    ) as HTMLTextAreaElement | null;

    expect(riskInput?.value).toBe('CHANNEL_RISK');
    expect(rationaleInput?.value).toBe('Single platform API risk.');

    await act(async () => {
      const inputDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

      inputDesc?.set?.call(riskInput, 'EDITED_RISK');

      riskInput!.dispatchEvent(new Event('input', { bubbles: true }));

      const areaDesc = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');

      areaDesc?.set?.call(rationaleInput, 'User edited rationale.');

      rationaleInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });

    await act(async () => {
      forceParentRender?.();
    });

    expect(riskInput?.value).toBe('EDITED_RISK');
    expect(rationaleInput?.value).toBe('User edited rationale.');

    const cancelBtn = Array.from(view.container.querySelectorAll('button')).find(
      (btn) => (btn.textContent ?? '').trim() === 'Cancel',
    );

    expect(cancelBtn).toBeDefined();

    await act(async () => {
      cancelBtn?.click();
    });

    expect(view.container.querySelector('input[aria-label="Challenge risk code"]')).toBeNull();

    await act(async () => {
      forceParentRender?.();
    });

    expect(view.container.querySelector('input[aria-label="Challenge risk code"]')).toBeNull();

    await act(async () => {
      updateProps?.({ key: 2, riskCode: 'SECOND_RISK', rationale: 'Fresh prefill rationale.' });
    });

    const reopenedRisk = view.container.querySelector(
      'input[aria-label="Challenge risk code"]',
    ) as HTMLInputElement | null;

    expect(reopenedRisk?.value).toBe('SECOND_RISK');

    await view.unmount();
  });
});
