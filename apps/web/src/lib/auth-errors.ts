import { getSafeRedirectPath } from '../server/env.ts';

const FALLBACK_AUTH_ERROR = 'Authentication could not be completed. Please try again.';

const AUTH_ERROR_MESSAGES = new Map<string, string>([
  ['access_denied', 'Sign-in was cancelled before it completed.'],
  ['signup_disabled', 'New account sign-ups are currently paused. Use an existing linked account.'],
  [
    'verified_email_required',
    'Your identity provider must supply a verified email address to create an account.',
  ],
  ['account_suspended', 'This account is suspended and cannot start a new session.'],
  [
    'account_not_linked',
    'This provider is not linked to the existing account with that email. Sign in with your linked provider first.',
  ],
  ['unable_to_create_user', 'Could not create your account from that identity provider profile.'],
  [
    'account_already_linked_to_different_user',
    'That provider account is already linked to a different Docket user.',
  ],
  [
    'unable_to_link_account',
    'Could not link that provider account. Confirm your email is verified with the provider.',
  ],
  [
    'SESSION_NOT_FRESH',
    'For your security, sign out and sign in again before unlinking an account.',
  ],
  [
    'FAILED_TO_UNLINK_LAST_ACCOUNT',
    'At least one sign-in method must stay linked to your account.',
  ],
]);

export function formatAuthError(code: string | null | undefined) {
  if (typeof code !== 'string') {
    return null;
  }

  const trimmed = code.trim();

  if (trimmed.length === 0) {
    return null;
  }

  return AUTH_ERROR_MESSAGES.get(trimmed) ?? FALLBACK_AUTH_ERROR;
}

export function buildErrorCallbackUrl(searchStr: string) {
  const params = new URLSearchParams(searchStr);

  params.delete('error');

  params.delete('error_description');

  const safeRedirect = getSafeRedirectPath(params.get('redirect'), '');
  const nextParams = new URLSearchParams();

  if (safeRedirect.length > 0) {
    nextParams.set('redirect', safeRedirect);
  }

  const query = nextParams.toString();

  return query.length > 0 ? `/sign-in?${query}` : '/sign-in';
}
