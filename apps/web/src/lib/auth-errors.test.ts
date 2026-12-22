import { describe, expect, it } from 'vite-plus/test';
import { buildErrorCallbackUrl, formatAuthError } from './auth-errors.ts';

describe('formatAuthError', () => {
  const knownCodes = [
    'access_denied',
    'signup_disabled',
    'verified_email_required',
    'account_suspended',
    'account_not_linked',
    'unable_to_create_user',
    'account_already_linked_to_different_user',
    'unable_to_link_account',
    'SESSION_NOT_FRESH',
    'FAILED_TO_UNLINK_LAST_ACCOUNT',
  ] as const;

  it('returns distinct readable messages for all documented auth error codes', () => {
    const messages = new Set<string>();

    for (const code of knownCodes) {
      const message = formatAuthError(code);

      expect(message).toBeTruthy();
      expect(message).not.toBe(code);
      expect(messages.has(message ?? '')).toBe(false);

      messages.add(message ?? '');
    }

    expect(formatAuthError('SESSION_NOT_FRESH')).toMatch(/sign out|sign in again/i);
    expect(formatAuthError('FAILED_TO_UNLINK_LAST_ACCOUNT')).toMatch(/last|at least one/i);
    expect(formatAuthError('verified_email_required')).toMatch(/verified email/i);
    expect(formatAuthError('account_suspended')).toMatch(/suspended|banned/i);
  });

  it('returns null for missing or whitespace-only error codes', () => {
    expect(formatAuthError(null)).toBeNull();
    expect(formatAuthError(undefined)).toBeNull();
    expect(formatAuthError('')).toBeNull();
    expect(formatAuthError('   \t\n  ')).toBeNull();
  });

  it('returns a safe fallback without echoing unknown codes or prototype property names', () => {
    const fallback = formatAuthError('totally_unknown_code_123');

    expect(fallback).toBeTruthy();
    expect(fallback).not.toContain('totally_unknown_code_123');

    for (const protoKey of ['__proto__', 'constructor', 'toString', 'valueOf', 'hasOwnProperty']) {
      expect(formatAuthError(protoKey)).toBe(fallback);
    }
  });
});

describe('buildErrorCallbackUrl', () => {
  it('preserves a safe redirect param and strips stale error parameters', () => {
    expect(buildErrorCallbackUrl('')).toBe('/sign-in');

    expect(buildErrorCallbackUrl('?error=access_denied&error_description=Cancelled')).toBe(
      '/sign-in',
    );

    expect(
      buildErrorCallbackUrl(
        '?redirect=%2Fsettings%2Fkeys&error=access_denied&error_description=Cancelled',
      ),
    ).toBe('/sign-in?redirect=%2Fsettings%2Fkeys');

    expect(buildErrorCallbackUrl('?redirect=%2Fcases%2Fabc%3Ftab%3Dexhibits&error=x')).toBe(
      '/sign-in?redirect=%2Fcases%2Fabc%3Ftab%3Dexhibits',
    );
  });

  it('drops unsafe redirect values when constructing the error callback URL', () => {
    expect(buildErrorCallbackUrl('?redirect=https://evil.example/phish&error=x')).toBe('/sign-in');
    expect(buildErrorCallbackUrl('?redirect=//evil.example/phish')).toBe('/sign-in');
  });
});
