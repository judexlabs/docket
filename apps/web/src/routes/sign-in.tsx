import { createFileRoute, useLocation, useNavigate, useRouter } from '@tanstack/react-router';
import { useState } from 'react';
import { TurnstileField } from '@/components/auth/turnstile-field.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { Input } from '@/components/ui/input.tsx';
import { Separator } from '@/components/ui/separator.tsx';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx';
import { authClient } from '@/lib/auth-client.ts';
import { getSafeRedirectPath } from '@/server/env.ts';
import { loadAuthPageConfig } from '@/server/web-loaders.ts';

function SignInPage() {
  const authConfig = Route.useLoaderData();

  const navigate = useNavigate();

  const router = useRouter();

  const searchStr = useLocation({ select: (location) => location.searchStr });

  const safeRedirect = getSafeRedirectPath(new URLSearchParams(searchStr).get('redirect'), '/');

  const [mode, setMode] = useState<'sign-in' | 'sign-up'>('sign-in');

  const [name, setName] = useState('');

  const [email, setEmail] = useState('');

  const [password, setPassword] = useState('');

  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);

  const [turnstileResetKey, setTurnstileResetKey] = useState(0);

  const [submitting, setSubmitting] = useState(false);

  const [oauthBusy, setOauthBusy] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  function resetTurnstile() {
    setTurnstileToken(null);

    setTurnstileResetKey((prev) => prev + 1);
  }

  async function handleEmailSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (authConfig.turnstileSiteKey && !turnstileToken) {
      setError('Complete the verification challenge before continuing.');

      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      const headers = turnstileToken ? { 'x-captcha-response': turnstileToken } : undefined;

      if (mode === 'sign-up') {
        const result = await authClient.signUp.email({
          name: name.trim(),
          email: email.trim(),
          password,
          fetchOptions: headers ? { headers } : undefined,
        });

        if (result.error) {
          setError(result.error.message ?? 'Unable to create account.');

          resetTurnstile();

          return;
        }
      } else {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
          fetchOptions: headers ? { headers } : undefined,
        });

        if (result.error) {
          setError(result.error.message ?? 'Invalid email or password.');

          resetTurnstile();

          return;
        }
      }

      await router.invalidate();

      await navigate({ href: safeRedirect });
    } catch {
      setError('Authentication request failed. Please try again.');

      resetTurnstile();
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSocialSignIn(provider: 'github' | 'oidc') {
    setOauthBusy(provider);

    setError(null);

    try {
      const result = await authClient.signIn.social({
        provider,
        callbackURL: safeRedirect,
      });

      if (result.error) {
        setError(result.error.message ?? 'OAuth sign-in failed.');
      }
    } catch {
      setError('OAuth sign-in request failed.');
    } finally {
      setOauthBusy(null);
    }
  }

  const hasSocial = authConfig.providers.github || Boolean(authConfig.providers.oidc?.enabled);

  return (
    <section className="mx-auto flex w-full max-w-md flex-col gap-6 py-8">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            {mode === 'sign-in' ? 'Sign in to Docket' : 'Create a Docket account'}
          </CardTitle>
          <CardDescription>
            {authConfig.signupsEnabled
              ? 'Authenticate to file cases, attach exhibits, vote, and generate API keys.'
              : 'New account registrations are currently closed.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-4">
          {error ? (
            <p
              role="alert"
              className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
            >
              {error}
            </p>
          ) : null}

          <Tabs
            value={mode}
            onValueChange={(value) => {
              setMode(value as 'sign-in' | 'sign-up');

              setError(null);

              resetTurnstile();
            }}
          >
            <TabsList className="w-full">
              <TabsTrigger value="sign-in" className="flex-1">
                Sign in
              </TabsTrigger>
              <TabsTrigger value="sign-up" className="flex-1" disabled={!authConfig.signupsEnabled}>
                Create account
              </TabsTrigger>
            </TabsList>

            <TabsContent value="sign-in">
              <form onSubmit={handleEmailSubmit} className="mt-2 flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signin-email" className="text-xs font-medium text-ink-muted">
                    Email
                  </label>
                  <Input
                    id="signin-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signin-password" className="text-xs font-medium text-ink-muted">
                    Password
                  </label>
                  <Input
                    id="signin-password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                <TurnstileField
                  key={`turnstile-sign-in-${turnstileResetKey}`}
                  siteKey={authConfig.turnstileSiteKey}
                  action="sign-in"
                  onToken={setTurnstileToken}
                />
                <Button type="submit" disabled={submitting} className="mt-1 w-full">
                  {submitting ? 'Signing in...' : 'Sign in'}
                </Button>
              </form>
            </TabsContent>

            <TabsContent value="sign-up">
              <form onSubmit={handleEmailSubmit} className="mt-2 flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-name" className="text-xs font-medium text-ink-muted">
                    Display name
                  </label>
                  <Input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    required
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-email" className="text-xs font-medium text-ink-muted">
                    Email
                  </label>
                  <Input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="signup-password" className="text-xs font-medium text-ink-muted">
                    Password
                  </label>
                  <Input
                    id="signup-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
                <TurnstileField
                  key={`turnstile-sign-up-${turnstileResetKey}`}
                  siteKey={authConfig.turnstileSiteKey}
                  action="sign-up"
                  onToken={setTurnstileToken}
                />
                <Button
                  type="submit"
                  disabled={submitting || !authConfig.signupsEnabled}
                  className="mt-1 w-full"
                >
                  {submitting ? 'Creating account...' : 'Create account'}
                </Button>
              </form>
            </TabsContent>
          </Tabs>

          {hasSocial ? (
            <>
              <div className="flex items-center gap-3 py-1">
                <Separator className="flex-1" />
                <span className="text-xs text-ink-muted">or continue with</span>
                <Separator className="flex-1" />
              </div>
              <div className="flex flex-col gap-2">
                {authConfig.providers.github ? (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={oauthBusy !== null}
                    onClick={() => handleSocialSignIn('github')}
                  >
                    {oauthBusy === 'github' ? 'Redirecting...' : 'Continue with GitHub'}
                  </Button>
                ) : null}
                {authConfig.providers.oidc?.enabled ? (
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={oauthBusy !== null}
                    onClick={() => handleSocialSignIn('oidc')}
                  >
                    {oauthBusy === 'oidc'
                      ? 'Redirecting...'
                      : `Continue with ${authConfig.providers.oidc.name}`}
                  </Button>
                ) : null}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}

export const Route = createFileRoute('/sign-in')({
  loader: () => loadAuthPageConfig(),
  component: SignInPage,
});
