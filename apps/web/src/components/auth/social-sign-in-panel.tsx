import { Link } from '@tanstack/react-router';
import { SocialProviderIcon } from '@/components/auth/social-provider-icon.tsx';
import { Button } from '@/components/ui/button.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { getPrivacyUrl } from '@/lib/site-locale.ts';
import type { SocialProviderId } from '@/lib/social-providers.ts';
import type { PublicAuthConfig } from '@/server/env.ts';

export interface SocialSignInPanelProps {
  authConfig: PublicAuthConfig;
  errorMessage: string | null;
  busyProvider: string | null;
  onSignIn: (providerId: SocialProviderId | 'oidc') => void;
}

export function SocialSignInPanel({
  authConfig,
  errorMessage,
  busyProvider,
  onSignIn,
}: SocialSignInPanelProps) {
  const primaryProviders = authConfig.socialProviders.filter(
    (provider) => provider.tier === 'primary',
  );

  const secondaryProviders = authConfig.socialProviders.filter(
    (provider) => provider.tier === 'secondary',
  );

  const oidc = authConfig.oidc?.enabled ? authConfig.oidc : null;

  const isPureOidc = authConfig.socialProviders.length === 0 && oidc !== null;

  const isUnconfigured = authConfig.socialProviders.length === 0 && oidc === null;

  const isBusy = busyProvider !== null;

  return (
    <div className="flex flex-col gap-4">
      {errorMessage ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
        >
          {errorMessage}
        </p>
      ) : null}

      {!authConfig.signupsEnabled ? (
        <p
          role="status"
          className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-xs text-ink-muted"
        >
          New account sign-ups are currently paused. Existing linked accounts can still sign in.
        </p>
      ) : null}

      {isUnconfigured ? (
        <div
          role="status"
          className="rounded-md border border-border bg-surface-elevated px-4 py-3 text-sm leading-relaxed text-ink-muted"
        >
          No sign-in providers are configured for this instance yet. An operator needs to configure
          at least one OAuth provider or an OIDC identity provider before users can sign in.
        </div>
      ) : isPureOidc ? (
        <Button
          variant="default"
          className="w-full"
          disabled={isBusy}
          onClick={() => onSignIn('oidc')}
        >
          <SocialProviderIcon provider="oidc" />
          <span>{busyProvider === 'oidc' ? 'Redirecting...' : `Continue with ${oidc.name}`}</span>
        </Button>
      ) : (
        <div className="flex flex-col gap-3">
          {primaryProviders.length > 0 ? (
            <div className="flex flex-col gap-2">
              {primaryProviders.map((provider) => (
                <Button
                  key={provider.id}
                  variant="outline"
                  className="w-full bg-canvas hover:bg-surface-elevated"
                  disabled={isBusy}
                  onClick={() => onSignIn(provider.id)}
                >
                  <SocialProviderIcon provider={provider.id} />
                  <span>
                    {busyProvider === provider.id
                      ? 'Redirecting...'
                      : `Continue with ${provider.label}`}
                  </span>
                </Button>
              ))}
            </div>
          ) : null}

          {primaryProviders.length > 0 && secondaryProviders.length > 0 ? (
            <div className="flex items-center gap-3 py-1">
              <Separator className="flex-1" />
              <span className="text-xs text-ink-muted">More providers</span>
              <Separator className="flex-1" />
            </div>
          ) : null}

          {secondaryProviders.length > 0 ? (
            <div className="flex flex-col gap-2">
              {secondaryProviders.map((provider) => (
                <Button
                  key={provider.id}
                  variant="outline"
                  className="w-full bg-canvas hover:bg-surface-elevated"
                  disabled={isBusy}
                  onClick={() => onSignIn(provider.id)}
                >
                  <SocialProviderIcon provider={provider.id} />
                  <span>
                    {busyProvider === provider.id
                      ? 'Redirecting...'
                      : `Continue with ${provider.label}`}
                  </span>
                </Button>
              ))}
            </div>
          ) : null}

          {oidc ? (
            <div className="border-t border-border pt-3">
              <Button
                variant="outline"
                className="w-full bg-canvas hover:bg-surface-elevated"
                disabled={isBusy}
                onClick={() => onSignIn('oidc')}
              >
                <SocialProviderIcon provider="oidc" />
                <span>
                  {busyProvider === 'oidc' ? 'Redirecting...' : `Continue with ${oidc.name}`}
                </span>
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <p className="text-center text-xs leading-relaxed text-ink-muted">
        By continuing, you agree to the{' '}
        <Link
          to="/terms"
          className="text-ink underline decoration-border underline-offset-4 transition-[color] hover:text-accent"
        >
          Terms of Service
        </Link>{' '}
        and acknowledge the{' '}
        <a
          href={getPrivacyUrl('en')}
          target="_blank"
          rel="noopener noreferrer"
          className="text-ink underline decoration-border underline-offset-4 transition-[color] hover:text-accent"
        >
          Privacy Policy
        </a>
        .
      </p>
    </div>
  );
}
