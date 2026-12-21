import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  MAX_DRAFT_BODY_TEXT_CHARS,
  createDraftExhibitIdGenerator,
  normalizeDraftBodyText,
} from '../lib/case/draft.ts';
import { TurnstileField } from './auth/turnstile-field.tsx';
import { TiptapEditor } from './editor/tiptap-editor.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';

  document.querySelectorAll('script[data-docket-turnstile]').forEach((el) => el.remove());

  delete window.turnstile;
});

async function flushMicrotasks() {
  await Promise.resolve();

  await Promise.resolve();
}

describe('draft helpers', () => {
  it('generates monotonic unique draft exhibit IDs even after removing rows', () => {
    const nextId = createDraftExhibitIdGenerator(0);

    let rows = [nextId(), nextId()];

    expect(rows).toEqual(['draft_1', 'draft_2']);

    rows = rows.filter((id) => id !== 'draft_1');

    rows.push(nextId());

    expect(rows).toEqual(['draft_2', 'draft_3']);
    expect(new Set(rows).size).toBe(rows.length);
  });

  it('trims blank draft bodyText to undefined and truncates payloads at 8000 chars', () => {
    expect(normalizeDraftBodyText('   \n\t  ')).toBeUndefined();

    expect(normalizeDraftBodyText('  Concise brief  ')).toBe('Concise brief');

    const oversized = `  ${'x'.repeat(MAX_DRAFT_BODY_TEXT_CHARS + 500)}  `;

    const result = normalizeDraftBodyText(oversized);

    expect(result).toBeDefined();
    expect(result?.length).toBe(MAX_DRAFT_BODY_TEXT_CHARS);
  });
});

describe('TiptapEditor link input keyboard handling', () => {
  it('intercepts Enter to apply link without submitting parent form and Escape to close', async () => {
    let submitCount = 0;

    let latestJson: Record<string, unknown> | null = null;

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(
        <form
          onSubmit={(event) => {
            event.preventDefault();

            submitCount += 1;
          }}
        >
          <TiptapEditor
            label="Case brief"
            onChange={({ json }) => {
              latestJson = json;
            }}
          />
        </form>,
      );

      await flushMicrotasks();
    });

    const addLinkButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Add link"]',
    );

    expect(addLinkButton).not.toBeNull();

    await act(async () => {
      addLinkButton?.click();
    });

    const linkInput = container.querySelector<HTMLInputElement>('input[aria-label="Link URL"]');

    expect(linkInput).not.toBeNull();

    await act(async () => {
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

      if (linkInput && valueSetter?.set) {
        valueSetter.set.call(linkInput, 'https://example.com/evidence');
      }

      linkInput?.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const enterEvent = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });

    await act(async () => {
      linkInput?.dispatchEvent(enterEvent);
    });

    expect(enterEvent.defaultPrevented).toBe(true);
    expect(submitCount).toBe(0);
    expect(container.querySelector('input[aria-label="Link URL"]')).toBeNull();
    expect(latestJson).toBeNull();

    await act(async () => {
      addLinkButton?.click();
    });

    const reopenedInput = container.querySelector<HTMLInputElement>('input[aria-label="Link URL"]');

    expect(reopenedInput).not.toBeNull();

    const escapeEvent = new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
    });

    await act(async () => {
      reopenedInput?.dispatchEvent(escapeEvent);
    });

    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(submitCount).toBe(0);
    expect(container.querySelector('input[aria-label="Link URL"]')).toBeNull();

    await act(async () => {
      root.unmount();
    });
  });

  it('keeps toolbar active state synchronized when toggling marks via click', async () => {
    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<TiptapEditor label="Comment" onChange={() => undefined} />);

      await flushMicrotasks();
    });

    const boldButton = container.querySelector<HTMLButtonElement>('button[aria-label="Bold"]');

    expect(boldButton?.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      boldButton?.click();
    });

    expect(boldButton?.getAttribute('aria-pressed')).toBe('true');

    await act(async () => {
      boldButton?.click();
    });

    expect(boldButton?.getAttribute('aria-pressed')).toBe('false');

    await act(async () => {
      root.unmount();
    });
  });
});

describe('TurnstileField remount reset', () => {
  it('removes the spent widget and renders a fresh one when key/action resets', async () => {
    const renderedActions: Array<string | undefined> = [];

    const removedIds: string[] = [];

    const tokens: Array<string | null> = [];

    let widgetCounter = 0;

    window.turnstile = {
      render(_container, options) {
        widgetCounter += 1;

        renderedActions.push(options.action);

        options.callback(`tok-${widgetCounter}`);

        return `widget-${widgetCounter}`;
      },
      remove(id) {
        removedIds.push(id);
      },
    };

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(
        <TurnstileField
          key="turnstile-sign-in-0"
          siteKey="ts-site-key"
          action="sign-in"
          onToken={(t) => tokens.push(t)}
        />,
      );

      await flushMicrotasks();
    });

    expect(renderedActions).toEqual(['sign-in']);
    expect(tokens).toEqual(['tok-1']);

    await act(async () => {
      root.render(
        <TurnstileField
          key="turnstile-sign-in-1"
          siteKey="ts-site-key"
          action="sign-in"
          onToken={(t) => tokens.push(t)}
        />,
      );

      await flushMicrotasks();
    });

    expect(removedIds).toEqual(['widget-1']);
    expect(renderedActions).toEqual(['sign-in', 'sign-in']);
    expect(tokens).toEqual(['tok-1', 'tok-2']);

    await act(async () => {
      root.render(
        <TurnstileField
          key="turnstile-sign-up-2"
          siteKey="ts-site-key"
          action="sign-up"
          onToken={(t) => tokens.push(t)}
        />,
      );

      await flushMicrotasks();
    });

    expect(removedIds).toEqual(['widget-1', 'widget-2']);
    expect(renderedActions).toEqual(['sign-in', 'sign-in', 'sign-up']);
    expect(tokens.at(-1)).toBe('tok-3');

    await act(async () => {
      root.unmount();
    });
  });
});
