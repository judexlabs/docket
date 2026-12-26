import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  STATIC_ECOSYSTEM_CATALOG,
  resolveEcosystemHref,
  resolveOrgHomeHref,
  validateEcosystemCatalog,
} from '@/lib/ecosystem/catalog.ts';
import type { EcosystemCatalog } from '@/lib/ecosystem/types.ts';
import { EcosystemCatalogPanel, EcosystemSwitcher } from './ecosystem-switcher.tsx';
import {
  ECOSYSTEM_CACHE_KEY,
  ECOSYSTEM_CACHE_TTL_MS,
  type EcosystemFetcher,
  type EcosystemStorage,
} from './use-ecosystem-catalog.ts';

function createMemoryStorage(initial?: Readonly<Record<string, string>>): {
  storage: EcosystemStorage;
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    entries,
    storage: {
      getItem: (key) => entries.get(key) ?? null,
      setItem: (key, value) => {
        entries.set(key, value);
      },
    },
  };
}

function createThrowingStorage(): EcosystemStorage {
  return {
    getItem: () => {
      throw new DOMException('Blocked by privacy policy', 'SecurityError');
    },
    setItem: () => {
      throw new DOMException('Blocked by privacy policy', 'SecurityError');
    },
  };
}

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function createAlternateCatalog(updatedSubtitle: string): EcosystemCatalog {
  return {
    ...STATIC_ECOSYSTEM_CATALOG,
    items: STATIC_ECOSYSTEM_CATALOG.items.map((item) =>
      item.id === 'rostra'
        ? {
            ...item,
            subtitle: {
              ...item.subtitle,
              en: updatedSubtitle,
            },
          }
        : item,
    ),
  };
}

async function flushMicrotasks(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderNode(node: React.ReactNode): Promise<{
  container: HTMLDivElement;
  unmount: () => Promise<void>;
}> {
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

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('ecosystem catalog validation and href resolution', () => {
  it('ships the canonical 7-product static catalog including rostra and expected docsHref values', () => {
    expect(STATIC_ECOSYSTEM_CATALOG.schemaVersion).toBe(1);
    expect(STATIC_ECOSYSTEM_CATALOG.orgHomeUrl).toBe('https://judexlabs.com');
    expect(STATIC_ECOSYSTEM_CATALOG.items.map((item) => item.id)).toEqual([
      'docket',
      'remand',
      'inquest',
      'rubric',
      'miter',
      'assize',
      'rostra',
    ]);

    const docket = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'docket');
    const remand = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'remand');
    const inquest = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'inquest');
    const rostra = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'rostra');
    expect(docket?.docsHref).toBe('https://docket.judexlabs.com/how-it-works');
    expect(remand?.docsHref).toBe('https://remand.judexlabs.com/docs');
    expect(inquest?.docsHref).toBe('https://inquest.judexlabs.com/docs');
    expect(rostra?.docsHref).toBe('https://rostra.judexlabs.com/docs');
  });

  it('rejects malformed payloads and disallowed URLs', () => {
    const base = STATIC_ECOSYSTEM_CATALOG;
    expect(validateEcosystemCatalog(null)).toBeNull();
    expect(validateEcosystemCatalog({ ...base, schemaVersion: 2 })).toBeNull();
    expect(validateEcosystemCatalog({ ...base, orgHomeUrl: 'http://judexlabs.com' })).toBeNull();
    expect(
      validateEcosystemCatalog({ ...base, orgHomeUrl: 'https://evil.example.com' }),
    ).toBeNull();

    const withBadHref = {
      ...base,
      items: base.items.map((item) =>
        item.id === 'rostra' ? { ...item, href: 'https://github.com/other/rostra' } : item,
      ),
    };
    expect(validateEcosystemCatalog(withBadHref)).toBeNull();

    const withBadSubdomain = {
      ...base,
      items: base.items.map((item) =>
        item.id === 'docket' ? { ...item, href: 'https://evil-judexlabs.com' } : item,
      ),
    };
    expect(validateEcosystemCatalog(withBadSubdomain)).toBeNull();

    const withCredentials = {
      ...base,
      items: base.items.map((item) =>
        item.id === 'docket' ? { ...item, href: 'https://user:pass@docket.judexlabs.com' } : item,
      ),
    };
    expect(validateEcosystemCatalog(withCredentials)).toBeNull();
  });

  it('resolves locale prefixes only for products that support them', () => {
    const docket = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'docket');
    const remand = STATIC_ECOSYSTEM_CATALOG.items.find((item) => item.id === 'remand');
    if (!docket) {
      throw new Error('Missing docket product in STATIC_ECOSYSTEM_CATALOG');
    }
    if (!remand) {
      throw new Error('Missing remand product in STATIC_ECOSYSTEM_CATALOG');
    }

    expect(resolveEcosystemHref(docket, 'zh-cn')).toBe('https://docket.judexlabs.com');
    expect(resolveEcosystemHref(remand, 'en')).toBe('https://remand.judexlabs.com');
    expect(resolveEcosystemHref(remand, 'zh-cn')).toBe('https://remand.judexlabs.com/zh-cn');
    expect(resolveOrgHomeHref(STATIC_ECOSYSTEM_CATALOG, 'zh-cn')).toBe(
      'https://judexlabs.com/zh-cn',
    );
  });
});

describe('EcosystemSwitcher SSR and interactive behavior', () => {
  it('renders SSR fallback markup with all 7 products, aria-current on docket, and In Dev badges', () => {
    const triggerMarkup = renderToStaticMarkup(
      <EcosystemSwitcher
        currentProductId="docket"
        locale="en"
        catalogUrl={null}
        hrefOverrides={{ docket: '/' }}
      />,
    );
    expect(triggerMarkup).toContain('Docket');
    expect(triggerMarkup).toContain('Docket — Products');

    const panelMarkup = renderToStaticMarkup(
      <EcosystemCatalogPanel
        catalog={STATIC_ECOSYSTEM_CATALOG}
        currentProductId="docket"
        locale="en"
        hrefOverrides={{ docket: '/' }}
      />,
    );

    for (const label of [
      'Judex Labs',
      'Docket',
      'Remand',
      'Inquest',
      'Rubric',
      'Miter',
      'Assize',
      'Rostra',
    ]) {
      expect(panelMarkup).toContain(label);
    }

    expect(panelMarkup).toContain('href="/" aria-current="page"');
    const inDevMatches = panelMarkup.match(/>In Dev</g) ?? [];
    expect(inDevMatches).toHaveLength(2);
  });

  it('opens and closes popover via click and Escape key with expected link semantics', async () => {
    const { storage } = createMemoryStorage();
    const view = await renderNode(
      <EcosystemSwitcher
        currentProductId="docket"
        locale="en"
        catalogUrl={null}
        storage={storage}
        hrefOverrides={{ docket: '/' }}
      />,
    );

    try {
      const trigger = view.container.querySelector('button');
      expect(trigger).not.toBeNull();
      expect(trigger?.getAttribute('aria-expanded')).toBe('false');

      await act(async () => {
        trigger?.click();
      });

      const dialog = document.body.querySelector('[aria-label="Judex Labs ecosystem"]');
      expect(dialog).not.toBeNull();
      expect(trigger?.getAttribute('aria-expanded')).toBe('true');

      const currentLink = dialog?.querySelector('[aria-current="page"]');
      expect(currentLink?.getAttribute('href')).toBe('/');
      expect(currentLink?.getAttribute('target')).toBeNull();

      const rostraLink = Array.from(dialog?.querySelectorAll('a') ?? []).find((anchor) =>
        anchor.textContent?.includes('Rostra'),
      );
      expect(rostraLink?.getAttribute('href')).toBe('https://rostra.judexlabs.com');
      expect(rostraLink?.getAttribute('target')).toBe('_blank');
      expect(rostraLink?.getAttribute('rel')).toBe('noopener noreferrer');

      await act(async () => {
        dialog?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      });

      expect(document.body.querySelector('[aria-label="Judex Labs ecosystem"]')).toBeNull();
      expect(trigger?.getAttribute('aria-expanded')).toBe('false');
    } finally {
      await view.unmount();
    }
  });

  it('fetches live catalog with credentials omitted, caches it, and ignores URL-mismatched cache entries', async () => {
    const targetUrl = 'https://judexlabs.com/ecosystem.json';
    const cachedAt = Date.now();
    const staleOtherUrlCatalog = createAlternateCatalog('Wrong URL cache entry');
    const liveCatalog = createAlternateCatalog('Live validated render kernel');
    const { storage, entries } = createMemoryStorage({
      [ECOSYSTEM_CACHE_KEY]: JSON.stringify({
        url: 'https://other.judexlabs.com/ecosystem.json',
        fetchedAt: cachedAt,
        catalog: staleOtherUrlCatalog,
      }),
    });

    const calls: Array<{ input: string; init?: RequestInit }> = [];
    const fetcher: EcosystemFetcher = async (input, init) => {
      calls.push({ input, init });
      return createJsonResponse(liveCatalog);
    };

    const view = await renderNode(
      <EcosystemSwitcher
        currentProductId="docket"
        locale="en"
        catalogUrl={targetUrl}
        fetcher={fetcher}
        storage={storage}
      />,
    );

    try {
      await flushMicrotasks();

      expect(calls).toHaveLength(1);
      expect(calls[0]?.input).toBe(targetUrl);
      expect(calls[0]?.init?.credentials).toBe('omit');

      const trigger = view.container.querySelector('button');
      await act(async () => {
        trigger?.click();
      });

      const dialog = document.body.querySelector('[aria-label="Judex Labs ecosystem"]');
      expect(dialog?.textContent).toContain('Live validated render kernel');
      expect(dialog?.textContent).not.toContain('Wrong URL cache entry');

      const persistedRaw = entries.get(ECOSYSTEM_CACHE_KEY);
      expect(persistedRaw).toBeDefined();
      const persisted = JSON.parse(persistedRaw ?? '{}') as Record<string, unknown>;
      expect(persisted['url']).toBe(targetUrl);
    } finally {
      await view.unmount();
    }
  });

  it('rejects invalid live payloads and survives SecurityError storage without breaking fallback', async () => {
    const invalidPayload = {
      ...STATIC_ECOSYSTEM_CATALOG,
      items: STATIC_ECOSYSTEM_CATALOG.items.map((item) =>
        item.id === 'rostra'
          ? {
              ...item,
              href: 'https://attacker.example/rostra',
              subtitle: { ...item.subtitle, en: 'Injected payload' },
            }
          : item,
      ),
    };

    const fetcher: EcosystemFetcher = async () => createJsonResponse(invalidPayload);
    const throwingStorage = createThrowingStorage();

    const view = await renderNode(
      <EcosystemSwitcher
        currentProductId="docket"
        locale="en"
        catalogUrl="https://judexlabs.com/ecosystem.json"
        fetcher={fetcher}
        storage={throwingStorage}
      />,
    );

    try {
      await flushMicrotasks();

      const trigger = view.container.querySelector('button');
      await act(async () => {
        trigger?.click();
      });

      const dialog = document.body.querySelector('[aria-label="Judex Labs ecosystem"]');
      expect(dialog?.textContent).not.toContain('Injected payload');
      expect(dialog?.textContent).toContain('2D/3D deterministic staging & render');
      expect(dialog?.textContent).toContain('Rostra');
    } finally {
      await view.unmount();
    }
  });

  it('uses fresh cached catalog matching expectedUrl without refetching', async () => {
    const targetUrl = 'https://judexlabs.com/ecosystem.json';
    const cachedCatalog = createAlternateCatalog('Cached render kernel');
    const { storage } = createMemoryStorage({
      [ECOSYSTEM_CACHE_KEY]: JSON.stringify({
        url: targetUrl,
        fetchedAt: Date.now() - ECOSYSTEM_CACHE_TTL_MS / 2,
        catalog: cachedCatalog,
      }),
    });

    let fetchCount = 0;
    const fetcher: EcosystemFetcher = async () => {
      fetchCount += 1;
      return createJsonResponse(STATIC_ECOSYSTEM_CATALOG);
    };

    const view = await renderNode(
      <EcosystemSwitcher
        currentProductId="docket"
        locale="en"
        catalogUrl={targetUrl}
        fetcher={fetcher}
        storage={storage}
      />,
    );

    try {
      await flushMicrotasks();
      expect(fetchCount).toBe(0);

      const trigger = view.container.querySelector('button');
      await act(async () => {
        trigger?.click();
      });

      const dialog = document.body.querySelector('[aria-label="Judex Labs ecosystem"]');
      expect(dialog?.textContent).toContain('Cached render kernel');
    } finally {
      await view.unmount();
    }
  });
});
