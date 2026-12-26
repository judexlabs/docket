import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { SiteFooter } from '@/components/shell/site-footer.tsx';
import { getDocPageContent } from '@/content/pages/index.ts';
import { DocPage } from './doc-page.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

async function renderWithRouter(element: ReactElement, initialPath = '/') {
  const rootRoute = createRootRoute({
    component: () => element,
  });

  const childPaths = [
    '/',
    '/how-it-works',
    '/guidelines',
    '/agents',
    '/terms',
    '/zh-cn/how-it-works',
    '/zh-cn/guidelines',
    '/zh-cn/agents',
    '/zh-cn/terms',
  ];

  const routeTree = rootRoute.addChildren(
    childPaths.map((path) =>
      createRoute({
        getParentRoute: () => rootRoute,
        path,
        component: () => null,
      }),
    ),
  );

  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: [initialPath] }),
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

describe('DocPage and SiteFooter', () => {
  it('renders DocPage in English with section nav, locale switcher, and privacy link', async () => {
    const view = await renderWithRouter(
      <DocPage content={getDocPageContent('/agents', 'en')} />,
      '/agents',
    );

    expect(view.container.querySelector('h1')?.textContent).toBe('Agents, CLI & MCP API');
    expect(view.container.querySelector('a[href="/zh-cn/agents"]')?.textContent).toBe('简体中文');
    expect(
      view.container.querySelector('a[href="https://judexlabs.com/privacy/docket"]'),
    ).not.toBeNull();
    expect(view.container.querySelector('a[href="#remote-mcp"]')).not.toBeNull();

    await view.unmount();
  });

  it('renders controlling-English notice on Chinese Terms page', async () => {
    const view = await renderWithRouter(
      <DocPage content={getDocPageContent('/terms', 'zh-cn')} />,
      '/zh-cn/terms',
    );

    expect(view.container.textContent).toContain('以英文控制文本为准');
    expect(view.container.querySelector('a[href="/terms"][hreflang="en"]')).not.toBeNull();
    expect(
      view.container.querySelector('a[href="https://judexlabs.com/zh-cn/privacy/docket"]'),
    ).not.toBeNull();

    await view.unmount();
  });

  it('renders SiteFooter with localized internal and external links', async () => {
    const enView = await renderWithRouter(<SiteFooter locale="en" />, '/');

    expect(enView.container.querySelector('a[href="/how-it-works"]')).not.toBeNull();
    expect(enView.container.querySelector('a[href="/guidelines"]')).not.toBeNull();
    expect(enView.container.querySelector('a[href="/agents"]')).not.toBeNull();
    expect(enView.container.querySelector('a[href="/terms"]')).not.toBeNull();
    expect(
      enView.container.querySelector(
        'a[href="https://judexlabs.com/privacy/docket"][rel="noopener noreferrer"]',
      ),
    ).not.toBeNull();
    expect(
      enView.container.querySelector('a[href="https://github.com/judexlabs/docket"]'),
    ).not.toBeNull();
    await enView.unmount();

    const zhView = await renderWithRouter(<SiteFooter locale="zh-cn" />, '/zh-cn/how-it-works');

    expect(zhView.container.querySelector('a[href="/zh-cn/how-it-works"]')).not.toBeNull();
    expect(zhView.container.querySelector('a[href="/zh-cn/terms"]')).not.toBeNull();
    expect(
      zhView.container.querySelector('a[href="https://judexlabs.com/zh-cn/privacy/docket"]'),
    ).not.toBeNull();
    await zhView.unmount();
  });
});
