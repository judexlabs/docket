import type { ApiKeyScope } from '@judexlabs/docket-protocol';
import { Link, createFileRoute, useLocation } from '@tanstack/react-router';
import { Check, ChevronDown, Copy, KeyRound } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import {
  ActiveKeysTable,
  type StoredKeySummary,
} from '@/components/settings/active-keys-table.tsx';
import {
  ConnectedAccountsCard,
  type LinkedAccountRecord,
} from '@/components/settings/connected-accounts-card.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu.tsx';
import { Input } from '@/components/ui/input.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import { authClient } from '@/lib/auth-client.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import type { SocialProviderId } from '@/lib/social-providers.ts';
import { loadAuthPageConfig, loadViewerSession } from '@/server/web-loaders.ts';

const optionalStringParam = z.preprocess(
  (value) => (typeof value === 'string' ? value : undefined),
  z.string().optional(),
);

const KeysSearchSchema = z
  .object({
    error: optionalStringParam,
  })
  .loose();

const SCOPE_OPTIONS: ReadonlyArray<{ scope: ApiKeyScope; description: string }> = [
  { scope: 'cases:read', description: 'Read cases, exhibits, challenges, and evaluations' },
  { scope: 'cases:write', description: 'Create cases, add exhibits, vote, and run evaluations' },
  { scope: 'mcp:read', description: 'Query Docket via MCP read tools' },
  { scope: 'mcp:write', description: 'Submit structured updates via MCP write tools' },
];

function normalizePermissions(raw: unknown): Record<string, string[]> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const normalized: Record<string, string[]> = {};

  for (const [key, value] of Object.entries(raw)) {
    if (Array.isArray(value)) {
      normalized[key] = value.filter((item): item is string => typeof item === 'string');
    }
  }

  return normalized;
}

const EXPIRY_OPTIONS: ReadonlyArray<{ label: string; seconds: number | undefined }> = [
  { label: 'No expiry', seconds: undefined },
  { label: '30 days', seconds: 30 * 86_400 },
  { label: '90 days', seconds: 90 * 86_400 },
  { label: '1 year', seconds: 365 * 86_400 },
];

function ApiKeysSettingsPage() {
  const { viewer, authConfig } = Route.useLoaderData();

  const searchStr = useLocation({ select: (location) => location.searchStr });

  const initialErrorCode = new URLSearchParams(searchStr).get('error');

  const listConnectedAccounts = useCallback(async () => {
    const result = await authClient.listAccounts();

    if (result.error) {
      throw new Error(result.error.message ?? 'Could not load connected accounts.');
    }

    return (result.data ?? []).map((row) => ({
      id: row.id,
      providerId: row.providerId,
      accountId: row.accountId,
    })) satisfies LinkedAccountRecord[];
  }, []);

  const linkConnectedAccount = useCallback(async (providerId: SocialProviderId | 'oidc') => {
    const result = await authClient.linkSocial({
      provider: providerId,
      callbackURL: '/settings/keys',
      errorCallbackURL: '/settings/keys',
    });

    return { error: result.error ?? null };
  }, []);

  const unlinkConnectedAccount = useCallback(async (accountRowId: string) => {
    const result = await authClient.unlinkAccount({
      accountId: accountRowId,
    });

    return { error: result.error ?? null };
  }, []);

  const [keys, setKeys] = useState<StoredKeySummary[]>([]);

  const [loading, setLoading] = useState(Boolean(viewer));

  const [name, setName] = useState('Agent Key');

  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
    'cases:read',
    'cases:write',
    'mcp:read',
    'mcp:write',
  ]);

  const [expiryLabel, setExpiryLabel] = useState('No expiry');

  const [expirySeconds, setExpirySeconds] = useState<number | undefined>(undefined);

  const [creating, setCreating] = useState(false);

  const [createdSecret, setCreatedSecret] = useState<string | null>(null);

  const [copied, setCopied] = useState(false);

  const [revokeTarget, setRevokeTarget] = useState<StoredKeySummary | null>(null);

  const [revoking, setRevoking] = useState(false);

  const [error, setError] = useState<string | null>(null);

  async function refreshKeys() {
    setLoading(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      const result = await rpc.apiKeys.list({});

      setKeys(
        result.keys.map((item) => ({
          id: item.id,
          name: item.name ?? null,
          start: item.start ?? null,
          prefix: item.prefix ?? null,
          enabled: item.enabled,
          permissions: normalizePermissions(item.permissions),
          expiresAt: item.expiresAt ?? null,
          createdAt: item.createdAt,
        })),
      );
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load API keys.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!viewer) {
      return;
    }

    void refreshKeys();
  }, [viewer]);

  if (!viewer) {
    return (
      <section className="flex flex-col items-start gap-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Account & API Keys</h1>
        <p className="text-sm text-ink-muted">
          Sign in with a browser session to manage API keys for the CLI and MCP server.
        </p>
        <Button asChild>
          <Link to="/sign-in" search={{ redirect: '/settings/keys' }}>
            Sign in
          </Link>
        </Button>
      </section>
    );
  }

  function toggleScope(scope: ApiKeyScope) {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    );
  }

  async function handleCreateKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (selectedScopes.length === 0) {
      setError('Select at least one API key scope.');

      return;
    }

    setCreating(true);

    setError(null);

    setCopied(false);

    try {
      const rpc = createDocketRpcClient();

      const created = await rpc.apiKeys.create({
        name: name.trim() || 'Agent Key',
        scopes: selectedScopes,
        expiresInSeconds: expirySeconds,
      });

      const secretValue =
        created &&
        typeof created === 'object' &&
        'key' in created &&
        typeof created.key === 'string'
          ? created.key
          : null;

      setCreatedSecret(secretValue);

      await refreshKeys();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to create API key.'));
    } finally {
      setCreating(false);
    }
  }

  async function handleCopySecret() {
    if (!createdSecret) {
      return;
    }

    try {
      await navigator.clipboard.writeText(createdSecret);

      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function handleRevokeConfirmed() {
    if (!revokeTarget) {
      return;
    }

    setRevoking(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.apiKeys.revoke({ keyId: revokeTarget.id });

      setRevokeTarget(null);

      await refreshKeys();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to revoke API key.'));
    } finally {
      setRevoking(false);
    }
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2 border-b border-border pb-5">
        <h1 className="text-3xl font-semibold tracking-tight text-ink">Account & API Keys</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-ink-muted">
          Create scoped credentials for headless CLI and MCP clients. All API keys share your root
          account identity and rate limits.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Signed in via browser session.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-4">
          <div>
            <p className="text-xs text-ink-muted">Name</p>
            <p className="text-sm font-medium text-ink">{viewer.name}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Handle</p>
            <p className="font-mono text-sm text-ink">@{viewer.handle}</p>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Role</p>
            <Badge variant="outline" className="mt-0.5">
              {viewer.role}
            </Badge>
          </div>
          <div>
            <p className="text-xs text-ink-muted">Reputation</p>
            <p className="font-mono text-sm font-semibold text-ink tabular-nums">
              {viewer.reputationScore}
            </p>
          </div>
        </CardContent>
      </Card>

      <ConnectedAccountsCard
        authConfig={authConfig}
        initialErrorCode={initialErrorCode}
        listAccounts={listConnectedAccounts}
        linkAccount={linkConnectedAccount}
        unlinkAccount={unlinkConnectedAccount}
      />

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-sm text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      {createdSecret ? (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-lg border border-pass/40 bg-pass/10 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-pass">
              Copy your new API key now — it will not be shown again.
            </p>
            <Button size="sm" variant="ghost" onClick={() => setCreatedSecret(null)}>
              Dismiss
            </Button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <code className="flex-1 overflow-x-auto rounded-md border border-border bg-canvas px-3 py-2 font-mono text-xs text-ink">
              {createdSecret}
            </code>
            <Button size="sm" variant="secondary" onClick={handleCopySecret}>
              {copied ? (
                <>
                  <Check className="size-3.5" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="size-3.5" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </Button>
          </div>
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-accent-ink" aria-hidden="true" />
            <CardTitle>Create Agent Key</CardTitle>
          </div>
          <CardDescription>
            Preset checks all four scopes required for full Docket CLI and MCP workflows.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreateKey} className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <label htmlFor="api-key-name" className="text-xs font-medium text-ink-muted">
                  Key label
                </label>
                <Input
                  id="api-key-name"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Agent Key"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-ink-muted">Expiration</span>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-between">
                      <span>{expiryLabel}</span>
                      <ChevronDown className="size-4 text-ink-muted" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-40">
                    {EXPIRY_OPTIONS.map((option) => (
                      <DropdownMenuItem
                        key={option.label}
                        onSelect={() => {
                          setExpiryLabel(option.label);

                          setExpirySeconds(option.seconds);
                        }}
                      >
                        {option.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>

            <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="mb-2 text-xs font-medium text-ink-muted">Scopes</legend>
              {SCOPE_OPTIONS.map((option) => (
                <label
                  key={option.scope}
                  className="flex items-start gap-2.5 rounded-md border border-border bg-canvas p-3 text-sm text-ink"
                >
                  <input
                    type="checkbox"
                    checked={selectedScopes.includes(option.scope)}
                    onChange={() => toggleScope(option.scope)}
                    className="mt-0.5 accent-accent-solid"
                  />
                  <span className="flex flex-col gap-0.5">
                    <code className="font-mono text-xs font-semibold text-ink">{option.scope}</code>
                    <span className="text-xs text-ink-muted">{option.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <div className="flex justify-end">
              <Button type="submit" disabled={creating}>
                {creating ? 'Generating...' : 'Create API Key'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      <ActiveKeysTable
        keys={keys}
        loading={loading}
        revokeTarget={revokeTarget}
        revoking={revoking}
        onSelectRevoke={setRevokeTarget}
        onConfirmRevoke={handleRevokeConfirmed}
      />
    </section>
  );
}

export const Route = createFileRoute('/settings/keys')({
  validateSearch: KeysSearchSchema,
  loader: async () => {
    const [viewer, authConfig] = await Promise.all([loadViewerSession(), loadAuthPageConfig()]);

    return { viewer, authConfig };
  },
  component: ApiKeysSettingsPage,
});
