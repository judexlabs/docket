import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { consumeAiStreamResponse, parseAiStreamResponse } from '../lib/ai-stream.ts';
import { CaseCard } from './cases/case-card.tsx';
import { ChallengeList } from './cases/challenge-list.tsx';
import { ExhibitList } from './cases/exhibit-list.tsx';
import { TiptapJsonViewer } from './editor/tiptap-editor.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function renderWithRouter(node: React.ReactNode) {
  const rootRoute = createRootRoute({
    component: () => <>{node}</>,
  });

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

async function renderPlain(node: React.ReactNode) {
  const container = document.createElement('div');

  document.body.appendChild(container);

  const root = createRoot(container);

  await act(async () => {
    root.render(node);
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

describe('CaseCard', () => {
  const baseCase = {
    id: 'case_01',
    slug: 'freight-detention-ledger',
    title: 'Automated freight detention reconciliation ledger',
    oneLiner: 'Matches warehouse gate logs against carrier detention invoices automatically.',
    targetPersona: 'Independent freight brokers',
    category: 'workflow',
    lifecycleState: 'VIABLE' as const,
    qualityTier: 'STRESS_TESTED' as const,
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
    createdAt: Date.UTC(2026, 11, 20),
    authorHandle: 'maya',
  };

  it('renders lifecycle badge, quality tier, 4D and composite scores with tabular-nums', async () => {
    const view = await renderWithRouter(<CaseCard item={baseCase} />);

    const text = view.container.textContent ?? '';

    expect(text).toContain('VIABLE');
    expect(text).toContain('STRESS TESTED');
    expect(text).toContain('71');
    expect(text).toContain('76');
    expect(text).toContain('68');
    expect(text).toContain('64');
    expect(text).toContain('24');
    expect(text).not.toContain('Unverified — no verified exhibits yet');
    expect(view.container.querySelectorAll('.tabular-nums').length).toBeGreaterThanOrEqual(2);

    const caseLink = view.container.querySelector('h2 a');

    expect(caseLink?.getAttribute('href')).toBe('/cases/freight-detention-ledger');
    expect(view.container.querySelector('a[href="/u/maya"]')?.textContent).toBe('@maya');

    await view.unmount();
  });

  it('shows unverified hint when verifiedExhibitCount is zero', async () => {
    const view = await renderWithRouter(
      <CaseCard
        item={{
          ...baseCase,
          lifecycleState: 'FILED',
          qualityTier: 'UNVERIFIED',
          verifiedExhibitCount: 0,
        }}
      />,
    );

    expect(view.container.textContent ?? '').toContain('Unverified — no verified exhibits yet');

    await view.unmount();
  });
});

describe('ChallengeList', () => {
  const sampleChallenges = [
    {
      id: 'chl_evidence_1',
      authorId: 'user_challenger',
      basis: 'EVIDENCE' as const,
      riskCode: 'DISTRIBUTION_FRICTION',
      severity: 'CRITICAL' as const,
      rationale: 'Brokers rely on incumbent TMS plugins rather than standalone tools.',
      linkedExhibitIdsJson: '["exh_1"]',
      status: 'OPEN' as const,
      createdAt: Date.UTC(2026, 11, 20),
    },
    {
      id: 'chl_hyp_2',
      authorId: 'user_author',
      basis: 'HYPOTHESIS' as const,
      riskCode: 'PRICING_CEILING',
      severity: 'MEDIUM' as const,
      rationale: 'Small brokers may prefer per-invoice billing over monthly seats.',
      linkedExhibitIdsJson: '[]',
      status: 'OPEN' as const,
      createdAt: Date.UTC(2026, 11, 21),
    },
  ];

  it('hides Mark Addressed for non-challenger non-mod case authors', async () => {
    const view = await renderPlain(
      <ChallengeList
        challenges={sampleChallenges}
        viewerId="user_author"
        viewerRole="user"
        onResolve={async () => undefined}
        onConfirmFatal={async () => undefined}
      />,
    );

    const buttons = Array.from(view.container.querySelectorAll('button')).map((b) =>
      (b.textContent ?? '').trim(),
    );

    expect(buttons.filter((label) => label === 'Mark Addressed')).toHaveLength(1);
    expect(buttons).not.toContain('Confirm Fatal');

    const text = view.container.textContent ?? '';

    expect(text).toContain('EVIDENCE');
    expect(text).toContain('HYPOTHESIS');

    await view.unmount();
  });

  it('shows Mark Addressed and Confirm Fatal for moderators and invokes resolve callback', async () => {
    const resolvedIds: string[] = [];

    const view = await renderPlain(
      <ChallengeList
        challenges={[sampleChallenges[0]!]}
        viewerId="user_mod"
        viewerRole="mod"
        onResolve={async (id) => {
          resolvedIds.push(id);
        }}
        onConfirmFatal={async () => undefined}
      />,
    );

    const markButton = Array.from(view.container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Mark Addressed'),
    );

    const confirmButton = Array.from(view.container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Confirm Fatal'),
    );

    expect(markButton).toBeDefined();
    expect(confirmButton).toBeDefined();

    await act(async () => {
      markButton?.click();
    });

    expect(resolvedIds).toEqual(['chl_evidence_1']);

    await view.unmount();
  });
});

describe('ExhibitList', () => {
  const hashA = 'a1b2c3d4e5f60000111122223333444455556666777788889999aaaabbbbcccc';
  const hashB = 'deadbeef12340000111122223333444455556666777788889999aaaabbbbcccc';
  const hashC = '0123456789ab0000111122223333444455556666777788889999aaaabbbbcccc';

  it('renders PENDING, VERIFIED, UNVERIFIED statuses, short SHA-256, and never renders raw HTML', async () => {
    const view = await renderPlain(
      <ExhibitList
        exhibits={[
          {
            id: 'exh_1',
            signalType: 'USER_COMPLAINT',
            sourceUrl: 'https://example.com/thread/1',
            excerptText: 'Brokers lose 4 hours weekly checking detention PDFs.',
            snapshotSha256: hashA,
            httpStatus: 200,
            verificationStatus: 'VERIFIED',
            capturedAt: Date.UTC(2026, 11, 18),
            verifiedAt: Date.UTC(2026, 11, 19),
          },
          {
            id: 'exh_2',
            signalType: 'OPEN_ISSUE',
            sourceUrl: 'javascript:alert(1)',
            excerptText: '<script>window.__xss=1</script><img src=x onerror=alert(1)>',
            snapshotSha256: hashB,
            httpStatus: null,
            verificationStatus: 'PENDING',
            capturedAt: Date.UTC(2026, 11, 19),
            verifiedAt: null,
          },
          {
            id: 'exh_3',
            signalType: 'OTHER',
            sourceUrl: 'https://example.com/dead-link',
            excerptText: 'Link returned 404 during verification.',
            snapshotSha256: hashC,
            httpStatus: 404,
            verificationStatus: 'UNVERIFIED',
            capturedAt: Date.UTC(2026, 11, 20),
            verifiedAt: null,
          },
        ]}
        canVerify={false}
      />,
    );

    const text = view.container.textContent ?? '';

    expect(text).toContain('VERIFIED');
    expect(text).toContain('PENDING');
    expect(text).toContain('UNVERIFIED');
    expect(text).toContain('a1b2c3d4e5f6');
    expect(text).toContain('deadbeef1234');
    expect(text).toContain('0123456789ab');
    expect(text).toContain('<script>window.__xss=1</script>');
    expect(text).toContain('Source URL omitted');

    expect(view.container.querySelectorAll('script')).toHaveLength(0);
    expect(view.container.querySelectorAll('img')).toHaveLength(0);

    const hrefs = Array.from(view.container.querySelectorAll('a')).map((a) =>
      a.getAttribute('href'),
    );

    expect(hrefs).toEqual(['https://example.com/thread/1', 'https://example.com/dead-link']);
    expect(view.container.innerHTML.toLowerCase()).not.toContain('javascript:');

    await view.unmount();
  });
});

describe('TiptapJsonViewer', () => {
  it('renders sanitized rich blocks and strips unsafe link schemes', async () => {
    const doc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Problem' }] },
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'Safe link',
              marks: [{ type: 'link', attrs: { href: 'https://example.com/spec' } }],
            },
            { type: 'text', text: ' and ' },
            {
              type: 'text',
              text: 'Unsafe link',
              marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
            },
          ],
        },
      ],
    });

    const view = await renderPlain(<TiptapJsonViewer bodyJson={doc} fallbackText="Fallback" />);

    expect(view.container.querySelector('h2')?.textContent).toBe('Problem');

    const links = Array.from(view.container.querySelectorAll('a'));

    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('https://example.com/spec');
    expect(view.container.textContent ?? '').toContain('Unsafe link');
    expect(view.container.innerHTML.toLowerCase()).not.toContain('javascript:');

    await view.unmount();
  });
});

describe('parseAiStreamResponse', () => {
  it('extracts evaluation payload and assistant text deltas from SSE stream', async () => {
    const payload = [
      `data: ${JSON.stringify({ type: 'start' })}`,
      `data: ${JSON.stringify({
        type: 'data-docket-evaluation',
        id: 'eval-1',
        data: {
          mode: 'draft',
          modelId: 'docket-heuristic-v1',
          degraded: true,
          degradedReason: 'NO_API_KEY',
          apiKeySource: 'none',
          openuiSpec: {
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
          },
        },
      })}`,
      `data: ${JSON.stringify({ type: 'text-start', id: 't1' })}`,
      `data: ${JSON.stringify({ type: 'text-delta', id: 't1', delta: 'First ' })}`,
      `data: ${JSON.stringify({ type: 'text-delta', id: 't1', delta: 'pass.' })}`,
      `data: ${JSON.stringify({ type: 'text-end', id: 't1' })}`,
      'data: [DONE]',
      '',
    ].join('\n\n');

    const response = new Response(payload, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });

    const parsed = await parseAiStreamResponse(response);

    expect(parsed.assistantText).toBe('First pass.');
    expect(parsed.evaluation?.modelId).toBe('docket-heuristic-v1');
    expect(parsed.evaluation?.degradedReason).toBe('NO_API_KEY');
    expect(parsed.evaluation?.openuiSpec?.version).toBe('1.0.0');
  });

  it('consumes SSE incrementally across split UTF-8 and partial line boundaries', async () => {
    const encoder = new TextEncoder();

    const frame1 = `data: ${JSON.stringify({ type: 'data-docket-partial', id: 'p1', data: { mode: 'draft', partial: { readiness: 'NEEDS_EVIDENCE' } } })}\n\n`;

    const frame2 = `data: ${JSON.stringify({ type: 'text-delta', id: 't1', delta: '你好 ' })}\n\n`;

    const frame3 = `data: ${JSON.stringify({ type: 'text-delta', id: 't1', delta: 'world' })}\n\n`;

    const rawBytes = encoder.encode(`${frame1}${frame2}${frame3}`);

    const splitA = Math.floor(frame1.length / 2);

    const splitB = encoder.encode(frame1).length + 45;

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(rawBytes.slice(0, splitA));

        controller.enqueue(rawBytes.slice(splitA, splitB));

        controller.enqueue(rawBytes.slice(splitB));

        controller.close();
      },
    });

    const response = new Response(stream, {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });

    const partials: unknown[] = [];

    const deltas: string[] = [];

    const parsed = await consumeAiStreamResponse(response, {
      onPartial: (partial) => partials.push(partial),
      onTextDelta: (delta) => deltas.push(delta),
    });

    expect(partials).toEqual([{ readiness: 'NEEDS_EVIDENCE' }]);
    expect(deltas).toEqual(['你好 ', 'world']);
    expect(parsed.assistantText).toBe('你好 world');
  });
});
