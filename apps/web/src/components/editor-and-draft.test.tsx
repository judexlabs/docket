import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  MAX_DRAFT_BODY_TEXT_CHARS,
  createDraftExhibitIdGenerator,
  normalizeDraftBodyText,
} from '../lib/case/draft.ts';
import {
  SimilarCasesCard,
  type SimilarCaseMatch,
  useSimilarCases,
} from './cases/similar-cases-card.tsx';
import { TiptapEditor } from './editor/tiptap-editor.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  vi.useRealTimers();

  document.body.innerHTML = '';
});

function setNativeInputValue(input: HTMLInputElement | null, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');

  if (input && descriptor?.set) {
    descriptor.set.call(input, value);

    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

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

describe('SimilarCasesCard and debounced lookup', () => {
  it('renders Kill Log dismissReason preview and target-blank links to matching dossiers', async () => {
    const items: SimilarCaseMatch[] = [
      {
        id: 'case_kill_1',
        slug: 'freight-detention-ledger',
        title: 'Automated freight detention ledger',
        oneLiner: 'Reconciles warehouse gate timestamps against carrier detention bills.',
        lifecycleState: 'DISMISSED',
        qualityTier: 'STRESS_TESTED',
        scoreComposite: 68,
        dismissReason: 'Incumbent TMS added free detention reconciliation.',
      },
      {
        id: 'case_viable_1',
        slug: 'freight-audit-helper',
        title: 'Freight invoice audit helper',
        oneLiner: 'Flags duplicate accessorial fees on LTL freight invoices.',
        lifecycleState: 'VIABLE',
        qualityTier: 'EVIDENCED',
        scoreComposite: 76,
        dismissReason: null,
      },
    ];

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<SimilarCasesCard items={items} />);
    });

    expect(container.textContent).toContain('Prior Art & Kill Log Matches');
    expect(container.textContent).toContain('Incumbent TMS added free detention reconciliation.');
    expect(container.textContent).toContain('DISMISSED');
    expect(container.textContent).toContain('VIABLE');

    const links = Array.from(container.querySelectorAll<HTMLAnchorElement>('a'));

    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute('href')).toBe('/cases/freight-detention-ledger');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
    expect(links[0]?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[1]?.getAttribute('href')).toBe('/cases/freight-audit-helper');
    expect(links[1]?.getAttribute('target')).toBe('_blank');
    expect(links[1]?.getAttribute('rel')).toBe('noopener noreferrer');

    await act(async () => {
      root.render(<SimilarCasesCard items={[]} />);
    });

    expect(container.textContent).toBe('');

    await act(async () => {
      root.unmount();
    });
  });

  it('debounces lookup by 500ms after length threshold and ignores stale in-flight responses', async () => {
    vi.useFakeTimers();

    const calls: Array<{ title: string; oneLiner?: string }> = [];

    const resolvers: Array<(value: SimilarCaseMatch[]) => void> = [];

    const fakeLookup = (input: { title: string; oneLiner?: string }) => {
      calls.push(input);

      return new Promise<SimilarCaseMatch[]>((resolve) => {
        resolvers.push(resolve);
      });
    };

    function Harness() {
      const [title, setTitle] = useState('');

      const [oneLiner, setOneLiner] = useState('');

      const { items, loading } = useSimilarCases(title, oneLiner, fakeLookup);

      return (
        <div>
          <input
            aria-label="Title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            aria-label="One-liner"
            value={oneLiner}
            onChange={(event) => setOneLiner(event.target.value)}
          />
          <span data-testid="loading">{loading ? 'yes' : 'no'}</span>
          <SimilarCasesCard items={items} loading={loading} />
        </div>
      );
    }

    const container = document.createElement('div');

    document.body.appendChild(container);

    const root = createRoot(container);

    await act(async () => {
      root.render(<Harness />);
    });

    const titleInput = container.querySelector<HTMLInputElement>('input[aria-label="Title"]');

    const oneLinerInput = container.querySelector<HTMLInputElement>(
      'input[aria-label="One-liner"]',
    );

    await act(async () => {
      setNativeInputValue(titleInput, 'Short');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(550);
    });

    expect(calls).toHaveLength(0);

    await act(async () => {
      setNativeInputValue(oneLinerInput, 'Detention claims automation');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(450);
    });

    expect(calls).toHaveLength(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.oneLiner).toBe('Detention claims automation');

    await act(async () => {
      setNativeInputValue(titleInput, 'Freight v2');
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(550);
    });

    expect(calls).toHaveLength(2);
    expect(calls[1]?.title).toBe('Freight v2');

    await act(async () => {
      resolvers[1]?.([
        {
          id: 'case_fresh',
          slug: 'fresh-match',
          title: 'Fresh Match Case',
          oneLiner: 'Fresh match.',
          lifecycleState: 'VIABLE',
          qualityTier: 'EVIDENCED',
          scoreComposite: 80,
          dismissReason: null,
        },
      ]);

      await flushMicrotasks();
    });

    expect(container.textContent).toContain('Fresh Match Case');

    await act(async () => {
      resolvers[0]?.([
        {
          id: 'case_stale',
          slug: 'stale-match',
          title: 'Stale Match Case',
          oneLiner: 'Stale match.',
          lifecycleState: 'DISMISSED',
          qualityTier: 'UNVERIFIED',
          scoreComposite: 40,
          dismissReason: 'Stale kill reason.',
        },
      ]);

      await flushMicrotasks();
    });

    expect(container.textContent).toContain('Fresh Match Case');
    expect(container.textContent).not.toContain('Stale Match Case');

    await act(async () => {
      root.unmount();
    });
  });
});
