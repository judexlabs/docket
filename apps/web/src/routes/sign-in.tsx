import { createFileRoute, useLocation } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { SocialSignInPanel } from '@/components/auth/social-sign-in-panel.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { authClient } from '@/lib/auth-client.ts';
import { buildErrorCallbackUrl, formatAuthError } from '@/lib/auth-errors.ts';
import type { SocialProviderId } from '@/lib/social-providers.ts';
import { getSafeRedirectPath } from '@/server/env.ts';
import { loadAuthPageConfig } from '@/server/web-loaders.ts';

const optionalStringParam = z.preprocess(
  (value) => (typeof value === 'string' ? value : undefined),
  z.string().optional(),
);

const SignInSearchSchema = z
  .object({
    redirect: optionalStringParam,
    error: optionalStringParam,
  })
  .loose();

function SignInPage() {
  const authConfig = Route.useLoaderData();

  const searchStr = useLocation({ select: (location) => location.searchStr });

  const searchParams = new URLSearchParams(searchStr);

  const safeRedirect = getSafeRedirectPath(searchParams.get('redirect'), '/');

  const queryError = formatAuthError(searchParams.get('error'));

  const errorCallbackURL = buildErrorCallbackUrl(searchStr);

  const [busyProvider, setBusyProvider] = useState<string | null>(null);

  const [actionError, setActionError] = useState<string | null>(null);

  async function handleSocialSignIn(provider: SocialProviderId | 'oidc') {
    setBusyProvider(provider);

    setActionError(null);

    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: safeRedirect,
        errorCallbackURL,
      });

      if (result.error) {
        setActionError(
          formatAuthError(result.error.code) ??
            result.error.message ??
            'Sign-in failed. Please try again.',
        );

        setBusyProvider(null);
      }
    } catch {
      setActionError('Sign-in request failed. Please try again.');

      setBusyProvider(null);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-6 py-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">Sign in to Docket</CardTitle>
          <CardDescription>
            {authConfig.signupsEnabled
              ? 'Use a verified identity provider to file cases, attach exhibits, vote, and manage API keys.'
              : 'Sign in with an existing linked account to access Docket.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SocialSignInPanel
            authConfig={authConfig}
            errorMessage={actionError ?? queryError}
            busyProvider={busyProvider}
            onSignIn={handleSocialSignIn}
          />
        </CardContent>
      </Card>
    </section>
  );
}

export const Route = createFileRoute('/sign-in')({
  validateSearch: SignInSearchSchema,
  loader: () => loadAuthPageConfig(),
  component: SignInPage,
});
