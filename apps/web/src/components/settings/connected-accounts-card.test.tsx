import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import type { SocialProviderId } from '../../lib/social-providers.ts';
import type { PublicAuthConfig } from '../../server/env.ts';
import {
  ConnectedAccountsCard,
  type ConnectedAccountsCardProps,
  type LinkedAccountRecord,
} from './connected-accounts-card.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function flushMicrotasks() {
  await Promise.resolve();

  await Promise.resolve();

  await Promise.resolve();
}

async function renderCard(props: ConnectedAccountsCardProps) {
  const container = document.createElement('div');

  document.body.appendChild(container);

  const root = createRoot(container);

  await act(async () => {
    root.render(<ConnectedAccountsCard {...props} />);

    await flushMicrotasks();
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

function findButtonByText(root: HTMLElement, label: string) {
  return Array.from(root.querySelectorAll('button')).find(
    (button) => (button.textContent ?? '').trim() === label,
  );
}

describe('ConnectedAccountsCard', () => {
  it('pure OIDC mode skips listAccounts, renders SSO notice, and only shows safe accountUrl link', async () => {
    let listCalls = 0;

    const withUrlConfig: PublicAuthConfig = {
      signupsEnabled: true,
      socialProviders: [],
      oidc: {
        enabled: true,
        providerId: 'oidc',
        name: 'Example Identity',
        accountUrl: 'https://sso.example.com/account',
      },
    };

    const withUrlView = await renderCard({
      authConfig: withUrlConfig,
      listAccounts: async () => {
        listCalls += 1;

        return [];
      },
      linkAccount: async () => ({}),
      unlinkAccount: async () => ({}),
    });

    expect(listCalls).toBe(0);
    expect(withUrlView.container.textContent).toContain('Example Identity');

    const link = withUrlView.container.querySelector('a');

    expect(link?.getAttribute('href')).toBe('https://sso.example.com/account');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');

    await withUrlView.unmount();

    const noUrlView = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [],
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Example Identity',
          accountUrl: null,
        },
      },
      listAccounts: async () => {
        listCalls += 1;

        return [];
      },
      linkAccount: async () => ({}),
      unlinkAccount: async () => ({}),
    });

    expect(listCalls).toBe(0);
    expect(noUrlView.container.querySelectorAll('a')).toHaveLength(0);

    await noUrlView.unmount();
  });

  it('filters credential rows, retains orphaned providers, includes oidc row, and uses row.id on unlink', async () => {
    const unlinkedRowIds: string[] = [];

    let rows: LinkedAccountRecord[] = [
      { id: 'acct_pk_cred', providerId: 'credential', accountId: 'legacy-cred' },
      { id: 'acct_pk_gh', providerId: 'github', accountId: 'gh-provider-uid-1' },
      { id: 'acct_pk_hf', providerId: 'huggingface', accountId: 'hf-provider-uid-9' },
    ];

    const view = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
        ],
        oidc: {
          enabled: true,
          providerId: 'oidc',
          name: 'Example SSO',
          accountUrl: 'https://sso.example.com/security',
        },
      },
      listAccounts: async () => rows,
      linkAccount: async () => ({}),
      unlinkAccount: async (accountRowId) => {
        unlinkedRowIds.push(accountRowId);

        rows = rows.filter((row) => row.id !== accountRowId);

        return {};
      },
    });

    const text = view.container.textContent ?? '';

    expect(text).not.toContain('credential');
    expect(text).toContain('GitHub');
    expect(text).toContain('Google');
    expect(text).toContain('Hugging Face');
    expect(text).toContain('Example SSO');

    const oidcLink = view.container.querySelector('a');

    expect(oidcLink?.getAttribute('href')).toBe('https://sso.example.com/security');
    expect(oidcLink?.getAttribute('target')).toBe('_blank');
    expect(oidcLink?.getAttribute('rel')).toBe('noopener noreferrer');

    const unlinkButtons = Array.from(view.container.querySelectorAll('button')).filter(
      (button) => (button.textContent ?? '').trim() === 'Unlink',
    );

    expect(unlinkButtons).toHaveLength(2);
    expect(unlinkButtons.every((button) => !button.disabled)).toBe(true);

    await act(async () => {
      unlinkButtons[0]?.click();

      await flushMicrotasks();
    });

    expect(unlinkedRowIds).toEqual(['acct_pk_gh']);

    const remainingUnlinkButtons = Array.from(view.container.querySelectorAll('button')).filter(
      (button) => (button.textContent ?? '').trim() === 'Unlink',
    );

    expect(remainingUnlinkButtons).toHaveLength(1);
    expect(remainingUnlinkButtons[0]?.disabled).toBe(true);

    await view.unmount();
  });

  it('computes the <= 1 disable guard across all non-credential rows including oidc in mixed mode', async () => {
    const rows: LinkedAccountRecord[] = [
      { id: 'acct_pk_cred', providerId: 'credential', accountId: 'legacy' },
      { id: 'acct_pk_oidc', providerId: 'oidc', accountId: 'oidc-sub-1' },
    ];

    const view = await renderCard({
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
      listAccounts: async () => rows,
      linkAccount: async () => ({}),
      unlinkAccount: async () => ({}),
    });

    const oidcUnlink = findButtonByText(view.container, 'Unlink');

    expect(oidcUnlink).toBeDefined();
    expect(oidcUnlink?.disabled).toBe(true);

    await view.unmount();
  });

  it('keeps link busy state locked on navigation start and clears on link error', async () => {
    const linkedProviders: Array<SocialProviderId | 'oidc'> = [];

    const navView = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
        ],
        oidc: null,
      },
      listAccounts: async () => [{ id: 'acct_pk_gh', providerId: 'github', accountId: 'gh-1' }],
      linkAccount: async (providerId) => {
        linkedProviders.push(providerId);

        return {};
      },
      unlinkAccount: async () => ({}),
    });

    const connectGoogle = findButtonByText(navView.container, 'Connect');

    expect(connectGoogle).toBeDefined();

    await act(async () => {
      connectGoogle?.click();

      await flushMicrotasks();
    });

    expect(linkedProviders).toEqual(['google']);

    const buttonsAfterStart = Array.from(navView.container.querySelectorAll('button'));

    expect(buttonsAfterStart.every((button) => button.disabled)).toBe(true);

    await navView.unmount();

    const errView = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
        ],
        oidc: null,
      },
      listAccounts: async () => [{ id: 'acct_pk_gh', providerId: 'github', accountId: 'gh-1' }],
      linkAccount: async () => ({ error: { code: 'account_already_linked_to_different_user' } }),
      unlinkAccount: async () => ({}),
    });

    await act(async () => {
      findButtonByText(errView.container, 'Connect')?.click();

      await flushMicrotasks();
    });

    expect(errView.container.querySelector('[role="alert"]')?.textContent).toMatch(
      /already linked/i,
    );

    expect(findButtonByText(errView.container, 'Connect')?.disabled).toBe(false);

    await errView.unmount();
  });

  it('surfaces SESSION_NOT_FRESH, preserves initialErrorCode when listAccounts fails, and distinguishes refresh failure after unlink', async () => {
    const preservedView = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [{ id: 'github', label: 'GitHub', tier: 'primary' }],
        oidc: null,
      },
      initialErrorCode: 'account_already_linked_to_different_user',
      listAccounts: async () => {
        throw new Error('network down');
      },
      linkAccount: async () => ({}),
      unlinkAccount: async () => ({}),
    });

    const preservedAlerts = Array.from(preservedView.container.querySelectorAll('[role="alert"]'))
      .map((node) => node.textContent ?? '')
      .join('\n');

    expect(preservedAlerts).toMatch(/already linked/i);
    expect(preservedAlerts).toMatch(/could not load connected accounts/i);

    await preservedView.unmount();

    let listCallCount = 0;

    const sessionView = await renderCard({
      authConfig: {
        signupsEnabled: true,
        socialProviders: [
          { id: 'github', label: 'GitHub', tier: 'primary' },
          { id: 'google', label: 'Google', tier: 'primary' },
        ],
        oidc: null,
      },
      listAccounts: async () => {
        listCallCount += 1;

        if (listCallCount > 1) {
          throw new Error('refresh failed');
        }

        return [
          { id: 'acct_pk_gh', providerId: 'github', accountId: 'gh-1' },
          { id: 'acct_pk_google', providerId: 'google', accountId: 'g-1' },
        ];
      },
      linkAccount: async () => ({}),
      unlinkAccount: async (accountRowId) => {
        if (accountRowId === 'acct_pk_gh') {
          return { error: { code: 'SESSION_NOT_FRESH' } };
        }

        return {};
      },
    });

    const unlinkButtons = Array.from(sessionView.container.querySelectorAll('button')).filter(
      (button) => (button.textContent ?? '').trim() === 'Unlink',
    );

    await act(async () => {
      unlinkButtons[0]?.click();

      await flushMicrotasks();
    });

    expect(sessionView.container.querySelector('[role="alert"]')?.textContent).toMatch(
      /sign out|sign in again/i,
    );

    expect(unlinkButtons[0]?.disabled).toBe(false);
    expect(unlinkButtons[0]?.textContent?.trim()).toBe('Unlink');

    await act(async () => {
      unlinkButtons[1]?.click();

      await flushMicrotasks();
    });

    expect(sessionView.container.textContent ?? '').toMatch(/unlinked.*reload/i);
    expect(sessionView.container.textContent ?? '').not.toMatch(/could not update connected/i);

    const remainingUnlinkButtons = Array.from(
      sessionView.container.querySelectorAll('button'),
    ).filter((button) => (button.textContent ?? '').trim() === 'Unlink');

    expect(remainingUnlinkButtons).toHaveLength(1);
    expect(remainingUnlinkButtons[0]?.disabled).toBe(true);
    expect(remainingUnlinkButtons[0]?.closest('div')?.textContent).toContain('GitHub');

    expect(
      findButtonByText(sessionView.container, 'Connect')?.closest('div')?.textContent,
    ).toContain('Google');

    expect(sessionView.container.textContent ?? '').toContain('Not connected');

    await sessionView.unmount();
  });
});
