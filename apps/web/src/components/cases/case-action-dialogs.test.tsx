import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { DismissCaseDialog, HideCaseDialog } from './case-action-dialogs.tsx';

beforeEach(() => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  document.body.innerHTML = '';
});

function setTextareaValue(textarea: HTMLTextAreaElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');

  if (descriptor?.set) {
    descriptor.set.call(textarea, value);
  }

  textarea.dispatchEvent(new Event('input', { bubbles: true }));
}

async function mountNode(node: React.ReactNode) {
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

describe('DismissCaseDialog and HideCaseDialog inline errors', () => {
  it('DismissCaseDialog shows inline role="alert" inside the dialog on rejection and clears on reopen', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);

      return (
        <DismissCaseDialog
          open={open}
          onOpenChange={setOpen}
          busy={false}
          onConfirm={async () => {
            throw new Error('Case state changed concurrently.');
          }}
        />
      );
    }

    const view = await mountNode(<Harness />);

    const dialog = document.body.querySelector('[role="dialog"]');

    expect(dialog).not.toBeNull();

    const submitBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Confirm Dismiss'),
    );

    expect(submitBtn).toBeDefined();

    await act(async () => {
      submitBtn?.click();

      await Promise.resolve();
    });

    const alert = dialog!.querySelector('[role="alert"]');

    expect(alert?.textContent).toContain('Case state changed concurrently.');

    const cancelBtn = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === 'Cancel',
    );

    await act(async () => {
      cancelBtn?.click();
    });

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    const triggerBtn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Dismiss'),
    );

    await act(async () => {
      triggerBtn?.click();
    });

    const reopened = document.body.querySelector('[role="dialog"]');

    expect(reopened).not.toBeNull();
    expect(reopened?.querySelector('[role="alert"]')).toBeNull();

    await view.unmount();
  });

  it('HideCaseDialog shows inline role="alert" inside the dialog on rejection and clears on reopen', async () => {
    function Harness() {
      const [open, setOpen] = useState(true);

      return (
        <HideCaseDialog
          open={open}
          onOpenChange={setOpen}
          busy={false}
          onConfirm={async () => {
            throw new Error('Moderator access required.');
          }}
        />
      );
    }

    const view = await mountNode(<Harness />);

    const dialog = document.body.querySelector('[role="dialog"]');

    expect(dialog).not.toBeNull();

    const textarea = dialog!.querySelector('textarea');

    expect(textarea).not.toBeNull();

    await act(async () => {
      setTextareaValue(textarea!, 'Spam duplicate filing');
    });

    const submitBtn = Array.from(dialog!.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Confirm Hide'),
    );

    expect(submitBtn).toBeDefined();

    await act(async () => {
      submitBtn?.click();

      await Promise.resolve();
    });

    const alert = dialog!.querySelector('[role="alert"]');

    expect(alert?.textContent).toContain('Moderator access required.');

    const cancelBtn = Array.from(dialog!.querySelectorAll('button')).find(
      (b) => (b.textContent ?? '').trim() === 'Cancel',
    );

    await act(async () => {
      cancelBtn?.click();
    });

    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    const triggerBtn = Array.from(view.container.querySelectorAll('button')).find((b) =>
      (b.textContent ?? '').includes('Hide Case'),
    );

    await act(async () => {
      triggerBtn?.click();
    });

    const reopened = document.body.querySelector('[role="dialog"]');

    expect(reopened).not.toBeNull();
    expect(reopened?.querySelector('[role="alert"]')).toBeNull();

    await view.unmount();
  });
});
