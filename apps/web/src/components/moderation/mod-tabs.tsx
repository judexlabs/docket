import { validateExhibitUrl } from '@judexlabs/docket-protocol';
import { Link } from '@tanstack/react-router';
import { CheckCircle2, ExternalLink, Eye, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { formatUtcDate } from '@/lib/case/ui.ts';
import type { createDocketRpcClient } from '@/lib/orpc-client.ts';

type RpcClient = ReturnType<typeof createDocketRpcClient>;

export type PendingPrecedent = Awaited<
  ReturnType<RpcClient['moderation']['listPendingPrecedents']>
>[number];

export type UnverifiedExhibit = Awaited<
  ReturnType<RpcClient['moderation']['listUnverifiedExhibits']>
>[number];

export type HiddenContent = Awaited<ReturnType<RpcClient['moderation']['listHiddenContent']>>;

type RunActionFn = (key: string, action: () => Promise<unknown>, fallback: string) => Promise<void>;

function safeExternalUrl(url: string | null | undefined) {
  if (!url) {
    return null;
  }

  return validateExhibitUrl(url).ok ? url : null;
}

function matchBadgeVariant(status: string) {
  if (status === 'EXACT' || status === 'PARTIAL') {
    return 'pass' as const;
  }

  if (status === 'MISMATCH') {
    return 'accent' as const;
  }

  return 'warn' as const;
}

export function PendingPrecedentsTab({
  items,
  loading,
  busyKey,
  rpc,
  runAction,
}: {
  items: ReadonlyArray<PendingPrecedent>;
  loading: boolean;
  busyKey: string | null;
  rpc: () => RpcClient;
  runAction: RunActionFn;
}) {
  if (loading && items.length === 0) {
    return <p className="text-sm text-ink-muted">Loading pending precedents...</p>;
  }

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-surface p-6 text-sm text-ink-muted">
        No pending precedents awaiting review.
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => {
        const safeRepo = safeExternalUrl(item.repoUrl);

        const safeLive = safeExternalUrl(item.liveUrl);

        const busy = busyKey === `prec:${item.id}`;

        return (
          <li
            key={item.id}
            className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="warn">{item.outcome}</Badge>
                  <span className="text-sm font-semibold text-ink">{item.name}</span>
                </div>
                <p className="text-xs text-ink-muted">
                  Case:{' '}
                  <Link
                    to="/cases/$slug"
                    params={{ slug: item.caseSlug }}
                    className="text-ink underline-offset-4 hover:underline"
                  >
                    {item.caseTitle}
                  </Link>{' '}
                  · submitted by{' '}
                  <Link
                    to="/u/$handle"
                    params={{ handle: item.authorHandle }}
                    className="font-mono text-ink underline-offset-4 hover:underline"
                  >
                    @{item.authorHandle}
                  </Link>{' '}
                  · {formatUtcDate(item.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      `prec:${item.id}`,
                      () => rpc().precedents.verify({ precedentId: item.id, status: 'VERIFIED' }),
                      'Failed to verify precedent.',
                    )
                  }
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>Verify</span>
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      `prec:${item.id}`,
                      () => rpc().precedents.verify({ precedentId: item.id, status: 'REJECTED' }),
                      'Failed to reject precedent.',
                    )
                  }
                >
                  <XCircle className="size-3.5" aria-hidden="true" />
                  <span>Reject</span>
                </Button>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-ink-muted">{item.summary}</p>
            {safeRepo || safeLive ? (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                {safeRepo ? (
                  <a
                    href={safeRepo}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-accent-ink underline-offset-4 hover:underline"
                  >
                    <span>Repository</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : null}
                {safeLive ? (
                  <a
                    href={safeLive}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-accent-ink underline-offset-4 hover:underline"
                  >
                    <span>Live Link</span>
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function UnverifiedExhibitsTab({
  items,
  loading,
  busyKey,
  rpc,
  runAction,
}: {
  items: ReadonlyArray<UnverifiedExhibit>;
  loading: boolean;
  busyKey: string | null;
  rpc: () => RpcClient;
  runAction: RunActionFn;
}) {
  if (loading && items.length === 0) {
    return <p className="text-sm text-ink-muted">Loading unverified exhibits...</p>;
  }

  if (items.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-surface p-6 text-sm text-ink-muted">
        No unverified or mismatched exhibits in the queue.
      </div>
    );
  }

  return (
    <ul className="flex flex-col gap-3">
      {items.map((exhibit) => {
        const safeSource = safeExternalUrl(exhibit.sourceUrl);

        const busy = busyKey === `exh:${exhibit.id}`;

        return (
          <li
            key={exhibit.id}
            className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={matchBadgeVariant(exhibit.excerptMatchStatus)}>
                    {exhibit.excerptMatchStatus}
                  </Badge>
                  <Badge variant="outline">{exhibit.verificationStatus}</Badge>
                  {exhibit.verificationNote ? (
                    <Badge variant="secondary">{exhibit.verificationNote}</Badge>
                  ) : null}
                  {exhibit.httpStatus !== null ? (
                    <span className="font-mono text-xs text-ink-muted tabular-nums">
                      HTTP {exhibit.httpStatus}
                    </span>
                  ) : null}
                </div>
                <p className="text-xs text-ink-muted">
                  Case:{' '}
                  <Link
                    to="/cases/$slug"
                    params={{ slug: exhibit.caseSlug }}
                    className="text-ink underline-offset-4 hover:underline"
                  >
                    {exhibit.caseTitle}
                  </Link>{' '}
                  · submitted by{' '}
                  <Link
                    to="/u/$handle"
                    params={{ handle: exhibit.authorHandle }}
                    className="font-mono text-ink underline-offset-4 hover:underline"
                  >
                    @{exhibit.authorHandle}
                  </Link>{' '}
                  · {formatUtcDate(exhibit.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="default"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      `exh:${exhibit.id}`,
                      () =>
                        rpc().exhibits.verify({
                          exhibitId: exhibit.id,
                          verificationStatus: 'VERIFIED',
                        }),
                      'Failed to verify exhibit.',
                    )
                  }
                >
                  Verify Override
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() =>
                    void runAction(
                      `exh:${exhibit.id}`,
                      () =>
                        rpc().exhibits.verify({
                          exhibitId: exhibit.id,
                          verificationStatus: 'UNVERIFIED',
                        }),
                      'Failed to mark exhibit unverified.',
                    )
                  }
                >
                  Keep Unverified
                </Button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="flex flex-col gap-1.5 rounded-md border border-border bg-canvas p-3">
                <span className="text-xs font-medium text-ink-muted">Submitted quote</span>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">
                  {exhibit.excerptText}
                </p>
              </div>
              <div className="flex flex-col gap-1.5 rounded-md border border-border bg-canvas p-3">
                <span className="text-xs font-medium text-ink-muted">Fetched preview</span>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-muted">
                  {exhibit.fetchedPreview || 'No fetched preview recorded.'}
                </p>
              </div>
            </div>

            {safeSource ? (
              <a
                href={safeSource}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-fit items-center gap-1 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
              >
                <span className="break-all">{safeSource}</span>
                <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export function HiddenContentTab({
  hiddenContent,
  busyKey,
  rpc,
  runAction,
}: {
  hiddenContent: HiddenContent;
  busyKey: string | null;
  rpc: () => RpcClient;
  runAction: RunActionFn;
}) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">
          Hidden Cases ({hiddenContent.cases.length})
        </h2>
        {hiddenContent.cases.length === 0 ? (
          <p className="text-sm text-ink-muted">No hidden cases.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {hiddenContent.cases.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface p-4"
              >
                <div className="flex flex-col gap-1">
                  <Link
                    to="/cases/$slug"
                    params={{ slug: item.slug }}
                    className="text-sm font-semibold text-ink underline-offset-4 hover:underline"
                  >
                    {item.title}
                  </Link>
                  <p className="text-xs text-ink-muted">
                    @{item.authorHandle} · hidden{' '}
                    {item.hiddenAt ? formatUtcDate(item.hiddenAt) : '—'}
                    {item.hiddenReason ? ` · ${item.hiddenReason}` : ''}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyKey === `case:${item.id}`}
                  onClick={() =>
                    void runAction(
                      `case:${item.id}`,
                      () => rpc().moderation.unhideCase({ caseId: item.id }),
                      'Failed to unhide case.',
                    )
                  }
                >
                  <Eye className="size-3.5" aria-hidden="true" />
                  <span>Unhide</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">
          Hidden Comments ({hiddenContent.comments.length})
        </h2>
        {hiddenContent.comments.length === 0 ? (
          <p className="text-sm text-ink-muted">No hidden comments.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {hiddenContent.comments.map((comment) => (
              <li
                key={comment.id}
                className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex flex-col gap-1">
                  <p className="text-xs text-ink-muted">
                    On{' '}
                    <Link
                      to="/cases/$slug"
                      params={{ slug: comment.caseSlug }}
                      className="text-ink underline-offset-4 hover:underline"
                    >
                      {comment.caseTitle}
                    </Link>{' '}
                    by @{comment.authorHandle} · hidden{' '}
                    {comment.hiddenAt ? formatUtcDate(comment.hiddenAt) : '—'}
                  </p>
                  <p className="text-sm text-ink">{comment.bodyText}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyKey === `cmt:${comment.id}`}
                  onClick={() =>
                    void runAction(
                      `cmt:${comment.id}`,
                      () => rpc().moderation.unhideComment({ commentId: comment.id }),
                      'Failed to unhide comment.',
                    )
                  }
                >
                  <Eye className="size-3.5" aria-hidden="true" />
                  <span>Unhide</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">
          Rejected Precedents ({hiddenContent.rejectedPrecedents.length})
        </h2>
        {hiddenContent.rejectedPrecedents.length === 0 ? (
          <p className="text-sm text-ink-muted">No rejected precedents.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {hiddenContent.rejectedPrecedents.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-border bg-surface p-4"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="accent">REJECTED</Badge>
                    <span className="text-sm font-semibold text-ink">{item.name}</span>
                  </div>
                  <p className="text-xs text-ink-muted">
                    Case:{' '}
                    <Link
                      to="/cases/$slug"
                      params={{ slug: item.caseSlug }}
                      className="text-ink underline-offset-4 hover:underline"
                    >
                      {item.caseTitle}
                    </Link>{' '}
                    · @{item.authorHandle}
                  </p>
                  <p className="text-sm text-ink-muted">{item.summary}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busyKey === `rej:${item.id}`}
                  onClick={() =>
                    void runAction(
                      `rej:${item.id}`,
                      () => rpc().precedents.verify({ precedentId: item.id, status: 'VERIFIED' }),
                      'Failed to restore precedent.',
                    )
                  }
                >
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  <span>Verify</span>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
