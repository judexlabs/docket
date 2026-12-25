import puppeteer, { type Browser, type BrowserWorker, type Page } from '@cloudflare/puppeteer';
import type { Fetcher } from '@cloudflare/workers-types';
import { validateExhibitUrl } from '@judexlabs/docket-protocol';
import type { ExhibitBrowserAdapter } from './exhibit-fetcher.ts';

const TOTAL_TIMEOUT_MS = 8_000;

const STABILITY_WAIT_MS = 2_500;

const NETWORK_IDLE_MS = 500;

const BLOCKED_RESOURCE_TYPES = new Set(['image', 'media', 'font', 'stylesheet']);

function createAbortError(signal?: AbortSignal) {
  if (signal?.reason instanceof Error) {
    return signal.reason;
  }

  if (typeof signal?.reason === 'string' && signal.reason.length > 0) {
    return new Error(signal.reason);
  }

  return new Error('Browser render aborted.');
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw createAbortError(signal);
  }
}

function remainingTimeoutMs(deadlineAt: number) {
  const remaining = deadlineAt - Date.now();

  if (remaining <= 0) {
    throw new Error('Browser render timed out.');
  }

  return remaining;
}

async function raceWithDeadline<T>(
  promise: Promise<T>,
  timeoutMs: number,
  signal?: AbortSignal,
  onLateResolve?: (value: T) => void,
) {
  throwIfAborted(signal);

  if (timeoutMs <= 0) {
    throw new Error('Browser render timed out.');
  }

  let settled = false;

  let timer: ReturnType<typeof setTimeout> | undefined;

  let onAbort: (() => void) | undefined;

  try {
    return await new Promise<T>((resolve, reject) => {
      timer = setTimeout(() => {
        if (!settled) {
          settled = true;

          reject(new Error('Browser render timed out.'));
        }
      }, timeoutMs);

      if (signal) {
        onAbort = () => {
          if (!settled) {
            settled = true;

            reject(createAbortError(signal));
          }
        };

        signal.addEventListener('abort', onAbort, { once: true });
      }

      promise.then(
        (value) => {
          if (settled) {
            onLateResolve?.(value);

            return;
          }

          settled = true;

          resolve(value);
        },
        (error: unknown) => {
          if (!settled) {
            settled = true;

            reject(error);
          }
        },
      );
    });
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }

    if (signal && onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

function reportCleanupError(label: string, error: unknown) {
  console.warn(`[docket] ${label}`, error);
}

function isBrowserWorker(value: unknown): value is BrowserWorker {
  return (
    typeof value === 'object' &&
    value !== null &&
    'fetch' in value &&
    typeof value.fetch === 'function'
  );
}

export function createCloudflareBrowserAdapter(
  binding: Fetcher,
  opts?: { launchImpl?: typeof puppeteer.launch },
) {
  const launch = opts?.launchImpl ?? ((endpoint: BrowserWorker) => puppeteer.launch(endpoint));

  return {
    async renderText(url: string, signal?: AbortSignal) {
      throwIfAborted(signal);

      const checked = validateExhibitUrl(url);

      if (!checked.ok) {
        throw new Error(checked.reason);
      }

      const deadlineAt = Date.now() + TOTAL_TIMEOUT_MS;

      let browser: Browser | null = null;

      let page: Page | null = null;

      let active = true;

      try {
        if (!isBrowserWorker(binding)) {
          throw new Error('Invalid browser binding.');
        }

        browser = await raceWithDeadline(
          launch(binding),
          remainingTimeoutMs(deadlineAt),
          signal,
          (lateBrowser) => {
            void lateBrowser.close().catch((error: unknown) => {
              reportCleanupError('late browser close failed', error);
            });
          },
        );

        page = await raceWithDeadline(
          browser.newPage(),
          remainingTimeoutMs(deadlineAt),
          signal,
          (latePage) => {
            void latePage.close().catch((error: unknown) => {
              reportCleanupError('late page close failed', error);
            });
          },
        );

        await page.setRequestInterception(true);

        page.on('request', (request) => {
          if (!active) {
            return;
          }

          const handleRequestError = (error: unknown) => {
            if (active) {
              reportCleanupError('request interception action failed', error);
            }
          };

          if (BLOCKED_RESOURCE_TYPES.has(request.resourceType())) {
            void request.abort('blockedbyclient').catch(handleRequestError);

            return;
          }

          const checkedRequest = validateExhibitUrl(request.url());

          if (!checkedRequest.ok) {
            void request.abort('blockedbyclient').catch(handleRequestError);

            return;
          }

          void request.continue().catch(handleRequestError);
        });

        await raceWithDeadline(
          page.goto(checked.normalizedUrl, {
            waitUntil: 'domcontentloaded',
            timeout: remainingTimeoutMs(deadlineAt),
          }),
          remainingTimeoutMs(deadlineAt),
          signal,
        );

        const stabilityBudget = Math.min(STABILITY_WAIT_MS, remainingTimeoutMs(deadlineAt));

        try {
          await raceWithDeadline(
            page.waitForNetworkIdle({
              idleTime: NETWORK_IDLE_MS,
              timeout: stabilityBudget,
            }),
            remainingTimeoutMs(deadlineAt),
            signal,
          );
        } catch (error) {
          if (signal?.aborted || Date.now() >= deadlineAt) {
            throw error;
          }
        }

        const extracted = await raceWithDeadline(
          page.evaluate(() => document.body?.innerText ?? ''),
          remainingTimeoutMs(deadlineAt),
          signal,
        );

        return typeof extracted === 'string' ? extracted : '';
      } finally {
        active = false;

        if (page) {
          try {
            await page.close();
          } catch (error) {
            reportCleanupError('page close failed', error);
          }
        }

        if (browser) {
          try {
            await browser.close();
          } catch (error) {
            reportCleanupError('browser close failed', error);
          }
        }
      }
    },
  } satisfies ExhibitBrowserAdapter;
}
