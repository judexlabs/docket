import type { Fetcher } from '@cloudflare/workers-types';
import type puppeteer from '@cloudflare/puppeteer';
import { describe, expect, it } from 'vite-plus/test';
import { createCloudflareBrowserAdapter } from './browser-adapter.ts';

interface FakeRequest {
  url(): string;
  resourceType(): string;
  abort(errorCode?: string): Promise<void>;
  continue(): Promise<void>;
}

function createFakeRequest(url: string, resourceType: string) {
  let aborted = 0;

  let continued = 0;

  const request: FakeRequest = {
    url: () => url,
    resourceType: () => resourceType,
    async abort() {
      aborted += 1;
    },
    async continue() {
      continued += 1;
    },
  };

  return {
    request,
    get aborted() {
      return aborted;
    },
    get continued() {
      return continued;
    },
  };
}

function createFakePuppeteerHarness(options?: {
  gotoError?: Error;
  evaluateResult?: unknown;
  evaluateError?: Error;
  subrequests?: Array<{ url: string; resourceType: string }>;
  waitForNetworkIdleError?: Error;
}) {
  let launchCalls = 0;

  let launchedBinding: unknown = null;

  let interceptionEnabled = false;

  let gotoUrl = '';

  let gotoWaitUntil = '';

  let gotoTimeout = 0;

  let networkIdleTimeout = 0;

  let pageClosed = 0;

  let browserClosed = 0;

  let requestHandler: ((req: FakeRequest) => void) | null = null;

  const dispatchedRequests: Array<{
    url: string;
    resourceType: string;
    aborted: number;
    continued: number;
  }> = [];

  const page = {
    async setRequestInterception(enabled: boolean) {
      interceptionEnabled = enabled;
    },
    on(event: string, handler: (req: FakeRequest) => void) {
      if (event === 'request') {
        requestHandler = handler;
      }
    },
    async goto(url: string, opts?: { waitUntil?: string; timeout?: number }) {
      gotoUrl = url;

      gotoWaitUntil = opts?.waitUntil ?? '';

      gotoTimeout = opts?.timeout ?? 0;

      if (requestHandler && options?.subrequests) {
        for (const sub of options.subrequests) {
          const fake = createFakeRequest(sub.url, sub.resourceType);

          requestHandler(fake.request);

          await Promise.resolve();

          dispatchedRequests.push({
            url: sub.url,
            resourceType: sub.resourceType,
            aborted: fake.aborted,
            continued: fake.continued,
          });
        }
      }

      if (options?.gotoError) {
        throw options.gotoError;
      }

      return null;
    },
    async waitForNetworkIdle(opts?: { idleTime?: number; timeout?: number }) {
      networkIdleTimeout = opts?.timeout ?? 0;

      if (options?.waitForNetworkIdleError) {
        throw options.waitForNetworkIdleError;
      }
    },
    async evaluate<T>(fn: () => T) {
      if (options?.evaluateError) {
        throw options.evaluateError;
      }

      if (options?.evaluateResult !== undefined) {
        return options.evaluateResult as T;
      }

      document.body.innerText = 'Rendered complaint quote from SPA';

      return fn();
    },
    async close() {
      pageClosed += 1;
    },
  };

  const browser = {
    async newPage() {
      return page;
    },
    async close() {
      browserClosed += 1;
    },
  };

  const launchImpl = (async (binding: unknown) => {
    launchCalls += 1;

    launchedBinding = binding;

    return browser;
  }) as unknown as typeof puppeteer.launch;

  return {
    launchImpl,
    dispatchedRequests,
    get launchCalls() {
      return launchCalls;
    },
    get launchedBinding() {
      return launchedBinding;
    },
    get interceptionEnabled() {
      return interceptionEnabled;
    },
    get gotoUrl() {
      return gotoUrl;
    },
    get gotoWaitUntil() {
      return gotoWaitUntil;
    },
    get gotoTimeout() {
      return gotoTimeout;
    },
    get networkIdleTimeout() {
      return networkIdleTimeout;
    },
    get pageClosed() {
      return pageClosed;
    },
    get browserClosed() {
      return browserClosed;
    },
  };
}

const dummyBinding = {
  fetch: async () => new Response('ok'),
} as unknown as Fetcher;

describe('createCloudflareBrowserAdapter', () => {
  it('aborts heavy assets and SSRF-disallowed subrequests while extracting document.body.innerText', async () => {
    const harness = createFakePuppeteerHarness({
      subrequests: [
        { url: 'https://example.com/app', resourceType: 'document' },
        { url: 'https://example.com/app.js', resourceType: 'script' },
        { url: 'https://example.com/hero.png', resourceType: 'image' },
        { url: 'https://example.com/intro.mp4', resourceType: 'media' },
        { url: 'https://example.com/inter.woff2', resourceType: 'font' },
        { url: 'https://example.com/styles.css', resourceType: 'stylesheet' },
        { url: 'https://169.254.169.254/latest/meta-data', resourceType: 'fetch' },
        { url: 'https://127.0.0.1/internal', resourceType: 'xhr' },
        { url: 'https://10.0.0.5/secret', resourceType: 'document' },
        { url: 'http://example.com/insecure', resourceType: 'fetch' },
      ],
    });

    const adapter = createCloudflareBrowserAdapter(dummyBinding, {
      launchImpl: harness.launchImpl,
    });

    const text = await adapter.renderText('https://example.com/app');

    expect(text).toBe('Rendered complaint quote from SPA');
    expect(harness.launchCalls).toBe(1);
    expect(harness.launchedBinding).toBe(dummyBinding);
    expect(harness.interceptionEnabled).toBe(true);
    expect(harness.gotoUrl).toBe('https://example.com/app');
    expect(harness.gotoWaitUntil).toBe('domcontentloaded');
    expect(harness.gotoTimeout).toBeGreaterThan(0);
    expect(harness.gotoTimeout).toBeLessThanOrEqual(8_000);
    expect(harness.networkIdleTimeout).toBeGreaterThan(0);
    expect(harness.networkIdleTimeout).toBeLessThanOrEqual(2_500);
    expect(harness.pageClosed).toBe(1);
    expect(harness.browserClosed).toBe(1);

    const byUrl = new Map(harness.dispatchedRequests.map((entry) => [entry.url, entry]));

    expect(byUrl.get('https://example.com/app')?.continued).toBe(1);
    expect(byUrl.get('https://example.com/app.js')?.continued).toBe(1);
    expect(byUrl.get('https://example.com/hero.png')?.aborted).toBe(1);
    expect(byUrl.get('https://example.com/intro.mp4')?.aborted).toBe(1);
    expect(byUrl.get('https://example.com/inter.woff2')?.aborted).toBe(1);
    expect(byUrl.get('https://example.com/styles.css')?.aborted).toBe(1);
    expect(byUrl.get('https://169.254.169.254/latest/meta-data')?.aborted).toBe(1);
    expect(byUrl.get('https://127.0.0.1/internal')?.aborted).toBe(1);
    expect(byUrl.get('https://10.0.0.5/secret')?.aborted).toBe(1);
    expect(byUrl.get('http://example.com/insecure')?.aborted).toBe(1);
  });

  it('closes page and browser in finally when navigation or evaluation throws', async () => {
    const gotoHarness = createFakePuppeteerHarness({
      gotoError: new Error('navigation failed'),
    });

    const gotoAdapter = createCloudflareBrowserAdapter(dummyBinding, {
      launchImpl: gotoHarness.launchImpl,
    });

    await expect(gotoAdapter.renderText('https://example.com/broken')).rejects.toThrow(
      'navigation failed',
    );

    expect(gotoHarness.pageClosed).toBe(1);
    expect(gotoHarness.browserClosed).toBe(1);

    const evalHarness = createFakePuppeteerHarness({
      evaluateError: new Error('evaluate failed'),
    });

    const evalAdapter = createCloudflareBrowserAdapter(dummyBinding, {
      launchImpl: evalHarness.launchImpl,
    });

    await expect(evalAdapter.renderText('https://example.com/broken-eval')).rejects.toThrow(
      'evaluate failed',
    );

    expect(evalHarness.pageClosed).toBe(1);
    expect(evalHarness.browserClosed).toBe(1);
  });

  it('tolerates stability wait timeout and returns empty string when body innerText is missing', async () => {
    const harness = createFakePuppeteerHarness({
      waitForNetworkIdleError: new Error('Timeout exceeded'),
      evaluateResult: '',
    });

    const adapter = createCloudflareBrowserAdapter(dummyBinding, {
      launchImpl: harness.launchImpl,
    });

    const text = await adapter.renderText('https://example.com/polling-spa');

    expect(text).toBe('');
    expect(harness.pageClosed).toBe(1);
    expect(harness.browserClosed).toBe(1);
  });

  it('rejects disallowed initial URLs and pre-aborted signals without launching', async () => {
    const harness = createFakePuppeteerHarness();

    const adapter = createCloudflareBrowserAdapter(dummyBinding, {
      launchImpl: harness.launchImpl,
    });

    await expect(adapter.renderText('https://169.254.169.254/latest/meta-data')).rejects.toThrow(
      /private|local|reserved/i,
    );

    const controller = new AbortController();

    controller.abort(new Error('caller cancelled'));

    await expect(adapter.renderText('https://example.com/app', controller.signal)).rejects.toThrow(
      /caller cancelled|abort/i,
    );

    expect(harness.launchCalls).toBe(0);
  });
});
