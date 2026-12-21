import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { TurnstileField } from './turnstile-field.tsx';

async function flushMicrotasks() {
  await Promise.resolve();

  await Promise.resolve();
}

describe('TurnstileField', () => {
  afterEach(() => {
    document.querySelectorAll('script[data-docket-turnstile]').forEach((el) => el.remove());

    delete window.turnstile;
  });

  it('removes a failed script element so a subsequent mount retries and renders cleanly', async () => {
    const tokens: Array<string | null> = [];

    const firstHost = document.createElement('div');

    document.body.appendChild(firstHost);

    const firstRoot = createRoot(firstHost);

    await act(async () => {
      firstRoot.render(<TurnstileField siteKey="ts-site-key" onToken={(t) => tokens.push(t)} />);
    });

    const firstScript = document.querySelector<HTMLScriptElement>('script[data-docket-turnstile]');

    expect(firstScript).not.toBeNull();

    await act(async () => {
      firstScript?.dispatchEvent(new Event('error'));

      await flushMicrotasks();
    });

    expect(document.querySelector('script[data-docket-turnstile]')).toBeNull();
    expect(firstHost.textContent).toContain('failed to load');

    await act(async () => {
      firstRoot.unmount();
    });

    firstHost.remove();

    const secondHost = document.createElement('div');

    document.body.appendChild(secondHost);

    const secondRoot = createRoot(secondHost);

    await act(async () => {
      secondRoot.render(
        <TurnstileField siteKey="ts-site-key" action="sign-in" onToken={(t) => tokens.push(t)} />,
      );
    });

    const secondScript = document.querySelector<HTMLScriptElement>('script[data-docket-turnstile]');

    expect(secondScript).not.toBeNull();
    expect(secondScript).not.toBe(firstScript);

    let removedId: string | null = null;

    window.turnstile = {
      render(_container, options) {
        options.callback('tok-123');

        return 'widget-1';
      },
      remove(id) {
        removedId = id;
      },
    };

    await act(async () => {
      secondScript?.dispatchEvent(new Event('load'));

      await flushMicrotasks();
    });

    expect(tokens.at(-1)).toBe('tok-123');

    await act(async () => {
      secondRoot.unmount();
    });

    expect(removedId).toBe('widget-1');

    secondHost.remove();
  });
});
