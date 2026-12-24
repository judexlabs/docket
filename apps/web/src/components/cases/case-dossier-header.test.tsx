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
import { CaseDossierHeader } from './case-dossier-header.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function renderHeader(hiddenAt: number | null) {
  const rootRoute = createRootRoute({
    component: () => (
      <CaseDossierHeader
        slug="sample-case"
        title="Sample Case Title"
        oneLiner="Clear one-liner explaining the validated problem."
        targetPersona="Engineers"
        category="devtools"
        bodyJson={JSON.stringify({ type: 'doc', content: [] })}
        bodyText=""
        authorHandle="maya"
        createdAt={Date.UTC(2026, 11, 20)}
        editedAt={null}
        hiddenAt={hiddenAt}
        dismissReason={null}
        lifecycleState="FILED"
        qualityTier="UNVERIFIED"
        verifiedExhibitCount={0}
        voteScore={3}
        viewerVote={0}
        signedIn={false}
        canEdit={false}
        canDismiss={false}
        canHide={false}
        canReopen={false}
        actionBusy={false}
        editOpen={false}
        onEditOpenChange={() => undefined}
        dismissOpen={false}
        onDismissOpenChange={() => undefined}
        hideOpen={false}
        onHideOpenChange={() => undefined}
        onVote={async () => undefined}
        onUpdateCase={async () => undefined}
        onDismiss={async () => undefined}
        onHideCase={async () => undefined}
        onReopen={async () => undefined}
      />
    ),
  });

  const signInRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/sign-in',
    component: () => <div>Sign in</div>,
  });

  const userRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/u/$handle',
    component: () => <div>User</div>,
  });

  const router = createRouter({
    routeTree: rootRoute.addChildren([signInRoute, userRoute]),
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

describe('CaseDossierHeader export visibility', () => {
  it('renders export menu when visible and hides it when hiddenAt is set', async () => {
    const visible = await renderHeader(null);

    expect(
      Array.from(visible.container.querySelectorAll('button')).some((b) =>
        (b.textContent ?? '').includes('Export'),
      ),
    ).toBe(true);

    await visible.unmount();

    const hidden = await renderHeader(Date.UTC(2026, 11, 21));

    expect(
      Array.from(hidden.container.querySelectorAll('button')).some((b) =>
        (b.textContent ?? '').includes('Export'),
      ),
    ).toBe(false);

    expect(hidden.container.textContent ?? '').toContain('hidden from public listings');

    await hidden.unmount();
  });
});
