import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { usePanelReview } from './use-panel-review.ts';

const activeServers: Array<ReturnType<typeof createServer>> = [];

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});

afterEach(async () => {
  vi.useRealTimers();

  document.body.innerHTML = '';

  while (activeServers.length > 0) {
    const server = activeServers.pop();

    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
});

async function startServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>,
) {
  const server = createServer((req, res) => {
    void handler(req, res);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));

  activeServers.push(server);

  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((res) => {
    resolve = res;
  });

  return { promise, resolve };
}

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': '*',
  });

  res.end(JSON.stringify({ json: data }));
}

async function flushAsync(turns = 6) {
  for (let i = 0; i < turns; i += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 10));
  }
}

describe('usePanelReview polling and stale response guards', () => {
  it('excludes active BYOK SSE run from polling and stops polling on 404 after SSE drop', async () => {
    let getPanelRunCalls = 0;

    let sseRes!: ServerResponse;

    const serverUrl = await startServer((req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
        });

        res.end();

        return;
      }

      const url = req.url ?? '/';

      if (url.endsWith('/evaluations/listPanelRunsByCase')) {
        sendJson(res, 200, []);

        return;
      }

      if (url.endsWith('/api/ai/panel')) {
        sseRes = res;

        res.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
        });

        res.write(`event: seat-started\ndata: ${JSON.stringify({ runId: 'run_byok_drop_1' })}\n\n`);

        return;
      }

      if (url.endsWith('/evaluations/getPanelRun')) {
        getPanelRunCalls += 1;

        sendJson(res, 404, {
          defined: true,
          code: 'NOT_FOUND',
          status: 404,
          message: 'Missing',
        });

        return;
      }

      sendJson(res, 200, {});
    });

    let trigger!: (byokKey: string) => Promise<void>;

    function Harness() {
      const state = usePanelReview('case_1', async () => undefined, { baseUrl: serverUrl });

      trigger = state.triggerPanel;

      return <div data-runs={state.panelRuns.map((item) => item.id).join(',')} />;
    }

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<Harness />);

      await flushAsync();
    });

    let panelPromise!: Promise<void>;

    await act(async () => {
      panelPromise = trigger('sk-byok-live-key');

      await flushAsync();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);

      await flushAsync();
    });

    expect(getPanelRunCalls).toBe(0);

    await act(async () => {
      sseRes.destroy(new Error('network drop'));

      await expect(panelPromise).rejects.toThrow();

      await flushAsync();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2200);

      await flushAsync();
    });

    expect(getPanelRunCalls).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8000);

      await flushAsync();
    });

    expect(getPanelRunCalls).toBe(1);

    await act(async () => {
      root.unmount();
    });
  });

  it('ignores stale loadRuns responses after caseId changes or unmount', async () => {
    const firstList = createDeferred<unknown[]>();

    const secondList = createDeferred<unknown[]>();

    let listCallCount = 0;

    const serverUrl = await startServer(async (req, res) => {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'access-control-allow-origin': '*',
          'access-control-allow-headers': '*',
          'access-control-allow-methods': 'POST, OPTIONS',
        });

        res.end();

        return;
      }

      if ((req.url ?? '/').endsWith('/evaluations/listPanelRunsByCase')) {
        listCallCount += 1;

        const payload = await (listCallCount === 1 ? firstList.promise : secondList.promise);

        sendJson(res, 200, payload);

        return;
      }

      sendJson(res, 200, {});
    });

    let observedRunIds: string[] = [];

    function Harness({ caseId }: { caseId: string }) {
      const state = usePanelReview(caseId, async () => undefined, { baseUrl: serverUrl });

      observedRunIds = state.panelRuns.map((item) => item.id);

      return <div>{observedRunIds.join(',')}</div>;
    }

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<Harness caseId="case_a" />);

      await flushAsync(2);
    });

    await act(async () => {
      root.render(<Harness caseId="case_b" />);

      await flushAsync(2);
    });

    const makeRun = (id: string, caseId: string) => ({
      id,
      caseId,
      status: 'COMPLETED',
      seatsCompleted: 4,
      seatsTotal: 4,
      consensusVerdict: 'VIABLE',
      synthesisJson: null,
      errorMessage: null,
      createdAt: 1000,
      completedAt: 2000,
    });

    await act(async () => {
      secondList.resolve([makeRun('run_b', 'case_b')]);

      await flushAsync();
    });

    expect(observedRunIds).toEqual(['run_b']);

    await act(async () => {
      firstList.resolve([makeRun('run_a_stale', 'case_a')]);

      await flushAsync();
    });

    expect(observedRunIds).toEqual(['run_b']);

    await act(async () => {
      root.unmount();
    });
  });
});
