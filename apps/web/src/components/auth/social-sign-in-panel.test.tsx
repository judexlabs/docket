import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { PublicAuthConfig } from '../../server/env.ts';
import type { SocialProviderId } from '../../lib/social-providers.ts';
import { SocialSignInPanel } from './social-sign-in-panel.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function renderPanel(props: {
  authConfig: PublicAuthConfig;
  errorMessage?: string | null;
  busyProvider?: string | null;
  onSignIn?: (providerId: SocialProviderId | 'oidc') => void;
}) {
  const rootRoute = createRootRoute({
    component: () => (
      <SocialSignInPanel
        authConfig={props.authConfig}
        errorMessage={props.errorMessage ?? null}
        busyProvider={props.busyProvider ?? null}
        onSignIn={props.onSignIn ?? (() => undefined)}
      />
    ),
  });

  const routeTree = rootRoute.addChildren([
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/',
      component: () => null,
    }),
    createRoute({
      getParentRoute: () => rootRoute,
      path: '/terms',
      component: () => null,
    }),
  ]);

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  const container = document.createElement('div');

  document.body.appendChild(container);

  const root = createRoot(container);

  await act(async () => {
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

function getButtonLabels(container: HTMLElement) {
  return Array.from(container.querySelectorAll('button')).map((button) =>
    (button.textContent ?? '').trim(),
  );
}

describe('SocialSignInPanel', () => {
  it('Form 1 (pure OIDC): renders only Continue with <oidc.name> with no divider or social buttons', async () => {
    const clicked: Array<SocialProviderId | 'oidc'> = [];

    const view = await renderPanel({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [],
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Example Identity',
          accountUrl: 'https://sso.example.com/account',
        },
      },
      onSignIn: (providerId) => {
        clicked.push(providerId);
      },
    });

    expect(getButtonLabels(view.container)).toEqual(['Continue with Example Identity']);
    expect(view.container.textContent).not.toContain('More providers');
    expect(view.container.querySelector('[data-slot="separator"]')).toBeNull();
    expect(view.container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();

    await act(async () => {
      view.container.querySelector('button')?.click();
    });

    expect(clicked).toEqual(['oidc']);

    await view.unmount();
  });

  it('Form 2 (self-hosted & mixed): renders primary buttons, divider only when secondary present, secondary buttons, and optional oidc button last', async () => {
    const clicked: Array<SocialProviderId | 'oidc'> = [];

    const fullView = await renderPanel({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
          { id: 'discord', label: 'Discord', tier: 'secondary' },
          { id: 'huggingface', label: 'Hugging Face', tier: 'secondary' },
        ],
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Example SSO',
          accountUrl: null,
        },
      },
      onSignIn: (providerId) => {
        clicked.push(providerId);
      },
    });

    expect(getButtonLabels(fullView.container)).toEqual([
      'Continue with GitHub',
      'Continue with Google',
      'Continue with Discord',
      'Continue with Hugging Face',
      'Continue with Example SSO',
    ]);

    expect(fullView.container.textContent).toContain('More providers');

    const buttons = Array.from(fullView.container.querySelectorAll('button'));

    await act(async () => {
      buttons[2]?.click();
    });

    expect(clicked).toEqual(['discord']);

    await fullView.unmount();

    const primaryOnlyView = await renderPanel({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [{ id: 'github', label: 'GitHub', tier: 'primary' }],
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Example SSO',
          accountUrl: null,
        },
      },
    });

    expect(getButtonLabels(primaryOnlyView.container)).toEqual([
      'Continue with GitHub',
      'Continue with Example SSO',
    ]);

    expect(primaryOnlyView.container.textContent).not.toContain('More providers');

    await primaryOnlyView.unmount();

    const secondaryOnlyView = await renderPanel({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'discord', label: 'Discord', tier: 'secondary' },
          { id: 'huggingface', label: 'Hugging Face', tier: 'secondary' },
        ],
        oidc: null,
      },
    });

    expect(getButtonLabels(secondaryOnlyView.container)).toEqual([
      'Continue with Discord',
      'Continue with Hugging Face',
    ]);

    expect(secondaryOnlyView.container.textContent).not.toContain('More providers');
    expect(secondaryOnlyView.container.querySelector('[data-slot="separator"]')).toBeNull();

    await secondaryOnlyView.unmount();
  });

  it('Form 3 (unconfigured): renders operator configuration notice with zero buttons', async () => {
    const view = await renderPanel({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [],
        oidc: null,
      },
    });

    expect(view.container.querySelectorAll('button')).toHaveLength(0);
    expect(view.container.textContent).toMatch(/no sign-in providers are configured/i);

    await view.unmount();
  });

  it('displays signup-paused notice, error alert, and disables all buttons while busy', async () => {
    const view = await renderPanel({
      authConfig: {
        signupsEnabled: false,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
        ],
        oidc: null,
      },
      errorMessage: 'Sign-in was cancelled.',
      busyProvider: 'github',
    });

    expect(view.container.querySelector('[role="alert"]')?.textContent).toBe(
      'Sign-in was cancelled.',
    );

    expect(view.container.textContent).toMatch(/sign-?ups are currently paused/i);

    const buttons = Array.from(view.container.querySelectorAll('button'));

    expect(buttons).toHaveLength(2);
    expect(buttons[0]?.disabled).toBe(true);
    expect(buttons[1]?.disabled).toBe(true);
    expect(buttons[0]?.textContent).toMatch(/redirecting/i);

    await view.unmount();
  });
});
