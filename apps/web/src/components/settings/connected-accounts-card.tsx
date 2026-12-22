import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { SocialProviderIcon } from '@/components/auth/social-provider-icon.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import { formatAuthError } from '@/lib/auth-errors.ts';
import {
  SOCIAL_PROVIDER_META,
  type SocialProviderId,
  sanitizeOidcAccountUrl,
} from '@/lib/social-providers.ts';
import type { PublicAuthConfig } from '@/server/env.ts';

export interface LinkedAccountRecord {
  id: string;
  providerId: string;
  accountId: string;
}

export interface ConnectedAccountsCardProps {
  authConfig: PublicAuthConfig;
  initialErrorCode?: string | null;
  listAccounts: () => Promise<LinkedAccountRecord[]>;
  linkAccount: (
    providerId: SocialProviderId | 'oidc',
  ) => Promise<{ error?: { code?: string; message?: string } | null }>;
  unlinkAccount: (
    accountRowId: string,
  ) => Promise<{ error?: { code?: string; message?: string } | null }>;
}

interface ProviderRowItem {
  key: string;
  providerId: string;
  label: string;
  linkableId: SocialProviderId | 'oidc' | null;
  accountRow: LinkedAccountRecord | null;
  accountUrl: string | null;
}

const KNOWN_PROVIDER_LABELS = new Map<string, string>([
  ...SOCIAL_PROVIDER_META.map((meta) => [meta.id, meta.label] satisfies [string, string]),
  ['oidc', 'OIDC / SSO'],
]);

function filterNonCredentialAccounts(records: ReadonlyArray<LinkedAccountRecord>) {
  return records.filter((record) => record.providerId !== 'credential');
}

function buildProviderRows(
  authConfig: PublicAuthConfig,
  linkedAccounts: ReadonlyArray<LinkedAccountRecord>,
) {
  const grouped = new Map<string, LinkedAccountRecord[]>();

  for (const record of linkedAccounts) {
    const existing = grouped.get(record.providerId);

    if (existing) {
      existing.push(record);
    } else {
      grouped.set(record.providerId, [record]);
    }
  }

  const rows: ProviderRowItem[] = [];

  const handledProviders = new Set<string>();

  for (const provider of authConfig.socialProviders) {
    handledProviders.add(provider.id);

    const matches = grouped.get(provider.id) ?? [];

    if (matches.length === 0) {
      rows.push({
        key: `unlinked:${provider.id}`,
        providerId: provider.id,
        label: provider.label,
        linkableId: provider.id,
        accountRow: null,
        accountUrl: null,
      });
    } else {
      for (const accountRow of matches) {
        rows.push({
          key: accountRow.id,
          providerId: provider.id,
          label: provider.label,
          linkableId: null,
          accountRow,
          accountUrl: null,
        });
      }
    }
  }

  if (authConfig.oidc?.enabled) {
    handledProviders.add('oidc');

    const safeOidcUrl = sanitizeOidcAccountUrl(authConfig.oidc.accountUrl ?? undefined);

    const matches = grouped.get('oidc') ?? [];

    if (matches.length === 0) {
      rows.push({
        key: 'unlinked:oidc',
        providerId: 'oidc',
        label: authConfig.oidc.name,
        linkableId: 'oidc',
        accountRow: null,
        accountUrl: safeOidcUrl,
      });
    } else {
      for (const accountRow of matches) {
        rows.push({
          key: accountRow.id,
          providerId: 'oidc',
          label: authConfig.oidc.name,
          linkableId: null,
          accountRow,
          accountUrl: safeOidcUrl,
        });
      }
    }
  }

  for (const accountRow of linkedAccounts) {
    if (handledProviders.has(accountRow.providerId)) {
      continue;
    }

    rows.push({
      key: accountRow.id,
      providerId: accountRow.providerId,
      label: KNOWN_PROVIDER_LABELS.get(accountRow.providerId) ?? accountRow.providerId,
      linkableId: null,
      accountRow,
      accountUrl: null,
    });
  }

  return rows;
}

export function ConnectedAccountsCard({
  authConfig,
  initialErrorCode,
  listAccounts,
  linkAccount,
  unlinkAccount,
}: ConnectedAccountsCardProps) {
  const oidc = authConfig.oidc?.enabled ? authConfig.oidc : null;

  const isPureOidc = authConfig.socialProviders.length === 0 && oidc !== null;

  const [accounts, setAccounts] = useState<LinkedAccountRecord[]>([]);

  const [loading, setLoading] = useState(!isPureOidc);

  const [actionError, setActionError] = useState<string | null>(() =>
    formatAuthError(initialErrorCode),
  );

  const [loadError, setLoadError] = useState<string | null>(null);

  const [notice, setNotice] = useState<string | null>(null);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    setActionError(formatAuthError(initialErrorCode));
  }, [initialErrorCode]);

  useEffect(() => {
    if (isPureOidc) {
      setLoading(false);

      setLoadError(null);

      return;
    }

    let cancelled = false;

    setLoading(true);

    setLoadError(null);

    listAccounts()
      .then((rows) => {
        if (!cancelled) {
          setAccounts(filterNonCredentialAccounts(rows));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('Could not load connected accounts. Reload the page to try again.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isPureOidc, listAccounts]);

  async function refreshAccounts() {
    const rows = await listAccounts();

    setAccounts(filterNonCredentialAccounts(rows));

    setLoadError(null);
  }

  async function handleLink(providerId: SocialProviderId | 'oidc') {
    setBusyKey(`link:${providerId}`);

    setActionError(null);

    setNotice(null);

    try {
      const result = await linkAccount(providerId);

      if (result.error) {
        setActionError(
          formatAuthError(result.error.code) ??
            result.error.message ??
            'Could not connect provider. Please try again.',
        );

        setBusyKey(null);
      }
    } catch {
      setActionError('Could not connect provider. Please try again.');

      setBusyKey(null);
    }
  }

  async function handleUnlink(accountRow: LinkedAccountRecord) {
    setBusyKey(`unlink:${accountRow.id}`);

    setActionError(null);

    setNotice(null);

    try {
      let unlinked = false;

      try {
        const result = await unlinkAccount(accountRow.id);

        if (result.error) {
          setActionError(
            formatAuthError(result.error.code) ??
              result.error.message ??
              'Could not unlink account. Please try again.',
          );

          return;
        }

        unlinked = true;
      } catch {
        setActionError('Could not unlink account. Please try again.');

        return;
      }

      try {
        await refreshAccounts();
      } catch {
        if (unlinked) {
          setNotice('Account was unlinked. Reload the page to refresh your connected accounts.');
        }
      }
    } finally {
      setBusyKey(null);
    }
  }

  if (isPureOidc) {
    const safeAccountUrl = sanitizeOidcAccountUrl(oidc.accountUrl ?? undefined);

    return (
      <Card>
        <CardHeader>
          <CardTitle>Connected Accounts</CardTitle>
          <CardDescription>
            Sign-in identity is managed externally through {oidc.name}.
          </CardDescription>
        </CardHeader>
        <CardContent className="gap-3">
          {actionError ? (
            <p
              role="alert"
              className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
            >
              {actionError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-canvas px-4 py-3">
            <div className="flex items-center gap-2.5 text-sm text-ink">
              <SocialProviderIcon provider="oidc" className="text-ink-muted" />
              <span>Managed via {oidc.name}</span>
            </div>
            {safeAccountUrl ? (
              <a
                href={safeAccountUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
              >
                <span>Manage at {oidc.name}</span>
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
            ) : null}
          </div>
        </CardContent>
      </Card>
    );
  }

  const rows = buildProviderRows(authConfig, accounts);

  const unlinkDisabledForLast = accounts.length <= 1;

  const isBusy = busyKey !== null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Connected Accounts</CardTitle>
        <CardDescription>
          Link verified identity providers to sign in interchangeably. At least one method must
          remain linked.
        </CardDescription>
      </CardHeader>
      <CardContent className="gap-3">
        {actionError ? (
          <p
            role="alert"
            className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
          >
            {actionError}
          </p>
        ) : null}

        {loadError ? (
          <p
            role="alert"
            className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
          >
            {loadError}
          </p>
        ) : null}

        {notice ? (
          <p
            role="status"
            className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-xs text-ink-muted"
          >
            {notice}
          </p>
        ) : null}

        {loading ? (
          <p className="text-sm text-ink-muted">Loading connected accounts...</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-ink-muted">No connected sign-in providers found.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {rows.map((row) => {
              const linked = row.accountRow !== null;

              const rowBusy =
                busyKey === (linked ? `unlink:${row.accountRow?.id}` : `link:${row.linkableId}`);

              return (
                <div
                  key={row.key}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-canvas px-4 py-3"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <SocialProviderIcon provider={row.providerId} className="text-ink-muted" />
                    <span className="text-sm font-medium text-ink">{row.label}</span>
                    <Badge variant={linked ? 'pass' : 'secondary'}>
                      {linked ? 'Connected' : 'Not connected'}
                    </Badge>
                    {row.accountUrl ? (
                      <a
                        href={row.accountUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
                      >
                        <span>Manage</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>

                  {linked && row.accountRow ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="bg-transparent hover:bg-surface-elevated"
                      disabled={isBusy || unlinkDisabledForLast}
                      onClick={() => {
                        if (row.accountRow) {
                          void handleUnlink(row.accountRow);
                        }
                      }}
                    >
                      {rowBusy ? 'Unlinking...' : 'Unlink'}
                    </Button>
                  ) : row.linkableId ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isBusy}
                      onClick={() => {
                        if (row.linkableId) {
                          void handleLink(row.linkableId);
                        }
                      }}
                    >
                      {rowBusy ? 'Redirecting...' : 'Connect'}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {!loading && accounts.length === 1 ? (
          <p className="text-xs text-ink-muted">
            Connect another provider before unlinking your only sign-in method.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
