import { useEffect, useRef, useState } from 'react';

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action?: string;
      callback: (token: string) => void;
      'expired-callback'?: () => void;
      'error-callback'?: () => void;
    },
  ) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstileScript() {
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }

  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-docket-turnstile]');

    const handleFailure = (scriptEl: HTMLScriptElement, message: string) => {
      scriptEl.remove();

      turnstileScriptPromise = null;

      reject(new Error(message));
    };

    if (existing) {
      existing.addEventListener(
        'load',
        () => {
          if (window.turnstile) {
            resolve(window.turnstile);
          } else {
            handleFailure(existing, 'Turnstile script loaded without API.');
          }
        },
        { once: true },
      );

      existing.addEventListener(
        'error',
        () => handleFailure(existing, 'Failed to load Turnstile script.'),
        { once: true },
      );

      return;
    }

    const script = document.createElement('script');

    script.src = TURNSTILE_SCRIPT_SRC;

    script.async = true;

    script.defer = true;

    script.dataset.docketTurnstile = 'true';

    script.addEventListener(
      'load',
      () => {
        if (window.turnstile) {
          resolve(window.turnstile);
        } else {
          handleFailure(script, 'Turnstile script loaded without API.');
        }
      },
      { once: true },
    );

    script.addEventListener(
      'error',
      () => handleFailure(script, 'Failed to load Turnstile script.'),
      { once: true },
    );

    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

interface TurnstileFieldProps {
  siteKey: string | null | undefined;
  action?: string;
  onToken: (token: string | null) => void;
  className?: string;
}

export function TurnstileField({ siteKey, action, onToken, className }: TurnstileFieldProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  const onTokenRef = useRef(onToken);

  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!siteKey) {
      return;
    }

    let cancelled = false;

    let widgetId: string | null = null;

    let activeApi: TurnstileApi | null = null;

    setLoadError(null);

    loadTurnstileScript()
      .then((api) => {
        if (cancelled || !containerRef.current) {
          return;
        }

        activeApi = api;

        widgetId = api.render(containerRef.current, {
          sitekey: siteKey,
          action,
          callback: (token) => onTokenRef.current(token),
          'expired-callback': () => onTokenRef.current(null),
          'error-callback': () => onTokenRef.current(null),
        });
      })
      .catch(() => {
        if (!cancelled) {
          onTokenRef.current(null);

          setLoadError('Verification widget failed to load. Please retry.');
        }
      });

    return () => {
      cancelled = true;

      if (activeApi && widgetId !== null) {
        activeApi.remove(widgetId);
      }
    };
  }, [siteKey, action]);

  if (!siteKey) {
    return null;
  }

  return (
    <div className={className}>
      <div ref={containerRef} />
      {loadError ? <p className="mt-2 text-xs text-accent-ink">{loadError}</p> : null}
    </div>
  );
}
