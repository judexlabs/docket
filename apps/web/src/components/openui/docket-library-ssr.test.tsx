// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vite-plus/test';

describe('docket-library SSR global-scope safety', () => {
  it('loads and renders SSR placeholder without calling crypto.randomUUID at module scope', async () => {
    const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');

    const restrictedCrypto = {
      randomUUID() {
        throw new Error('Disallowed operation called within global scope');
      },
    };

    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      writable: true,
      value: restrictedCrypto,
    });

    let mod: typeof import('./docket-library.tsx');

    try {
      mod = await import('./docket-library.tsx');

      const html = renderToString(
        <mod.DocketOpenUIRenderer response="root = EvaluationReport([])" />,
      );

      expect(html).toContain('Loading evaluation report...');
    } finally {
      if (originalCryptoDescriptor) {
        Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
      } else {
        Reflect.deleteProperty(globalThis, 'crypto');
      }
    }

    const lib = mod.getDocketOpenUILibrary();

    expect(lib.root).toBe('EvaluationReport');
    expect(mod.getDocketOpenUILibrary()).toBe(lib);
  });
});
