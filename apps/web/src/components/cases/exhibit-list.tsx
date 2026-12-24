import { type SignalType, validateExhibitUrl } from '@judexlabs/docket-protocol';
import { Link } from '@tanstack/react-router';
import { ChevronDown, ChevronUp, ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import { SIGNAL_TYPES } from '@/lib/case/constants.ts';
import type { ExhibitItem } from '@/lib/case/types.ts';
import { formatShortSha256, formatUtcDate, signalTypeLabel } from '@/lib/case/ui.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.tsx';
import { Input } from '../ui/input.tsx';
import { Textarea } from '../ui/textarea.tsx';

interface ExhibitListProps {
  exhibits: ReadonlyArray<ExhibitItem>;
  canVerify: boolean;
  highlightedExhibitId?: string | null;
  onVerify?: (exhibitId: string, status: 'VERIFIED' | 'UNVERIFIED') => Promise<void>;
  onAddExhibit?: (input: {
    signalType: SignalType;
    sourceUrl: string;
    excerptText: string;
  }) => Promise<void>;
}

function statusVariant(status: ExhibitItem['verificationStatus']) {
  if (status === 'VERIFIED') {
    return 'pass' as const;
  }

  if (status === 'UNVERIFIED') {
    return 'accent' as const;
  }

  return 'warn' as const;
}

function matchStatusVariant(status: NonNullable<ExhibitItem['excerptMatchStatus']>) {
  if (status === 'EXACT' || status === 'PARTIAL') {
    return 'pass' as const;
  }

  if (status === 'MISMATCH') {
    return 'accent' as const;
  }

  if (status === 'PENDING') {
    return 'warn' as const;
  }

  return 'secondary' as const;
}

export function ExhibitList({
  exhibits,
  canVerify,
  highlightedExhibitId = null,
  onVerify,
  onAddExhibit,
}: ExhibitListProps) {
  const [formOpen, setFormOpen] = useState(false);

  const [expandedMismatchIds, setExpandedMismatchIds] = useState<string[]>([]);

  const [signalType, setSignalType] = useState<SignalType>('USER_COMPLAINT');

  const [sourceUrl, setSourceUrl] = useState('');

  const [excerptText, setExcerptText] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  async function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!onAddExhibit) {
      return;
    }

    const checked = validateExhibitUrl(sourceUrl.trim());

    if (!checked.ok) {
      setError(checked.reason);

      return;
    }

    if (excerptText.trim().length === 0) {
      setError('Add a short excerpt supporting the claim.');

      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      await onAddExhibit({
        signalType,
        sourceUrl: checked.normalizedUrl,
        excerptText: excerptText.trim(),
      });

      setSourceUrl('');

      setExcerptText('');

      setFormOpen(false);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to attach exhibit.'));
    } finally {
      setSubmitting(false);
    }
  }

  function toggleMismatch(exhibitId: string) {
    setExpandedMismatchIds((prev) =>
      prev.includes(exhibitId) ? prev.filter((id) => id !== exhibitId) : [...prev, exhibitId],
    );
  }

  async function handleVerify(exhibitId: string, status: 'VERIFIED' | 'UNVERIFIED') {
    if (!onVerify) {
      return;
    }

    setBusyId(exhibitId);

    setError(null);

    try {
      await onVerify(exhibitId, status);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to update exhibit verification status.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section aria-labelledby="exhibits-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="exhibits-heading" className="text-xl font-semibold tracking-tight text-ink">
          Exhibits
          <span className="ml-2 font-mono text-sm font-normal text-ink-muted tabular-nums">
            ({exhibits.length})
          </span>
        </h2>
        {onAddExhibit ? (
          <Button variant="secondary" size="sm" onClick={() => setFormOpen((prev) => !prev)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{formOpen ? 'Cancel' : 'Add Exhibit'}</span>
          </Button>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      {formOpen && onAddExhibit ? (
        <form
          onSubmit={handleAdd}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="w-fit justify-between gap-2">
                  <span>{signalTypeLabel(signalType)}</span>
                  <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {SIGNAL_TYPES.map((item) => (
                  <DropdownMenuItem key={item} onSelect={() => setSignalType(item)}>
                    {signalTypeLabel(item)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Input
              type="url"
              required
              value={sourceUrl}
              onChange={(event) => setSourceUrl(event.target.value)}
              placeholder="https://example.com/public-thread"
              aria-label="Exhibit source URL"
            />
          </div>
          <Textarea
            required
            value={excerptText}
            onChange={(event) => setExcerptText(event.target.value)}
            placeholder="Paste a concise, verbatim excerpt (no full-page mirroring)."
            aria-label="Exhibit excerpt"
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Attaching...' : 'Attach Exhibit'}
            </Button>
          </div>
        </form>
      ) : null}

      {exhibits.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-surface p-5 text-sm text-ink-muted">
          No exhibits attached yet. Cases without at least one verified exhibit carry a heat penalty
          and cannot reach VIABLE.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {exhibits.map((exhibit) => {
            const checked = validateExhibitUrl(exhibit.sourceUrl);

            const safeUrl = checked.ok ? checked.normalizedUrl : null;

            const isMismatch = exhibit.excerptMatchStatus === 'MISMATCH';

            const mismatchExpanded = expandedMismatchIds.includes(exhibit.id);

            const isHighlighted = highlightedExhibitId === exhibit.id;

            return (
              <li
                key={exhibit.id}
                id={`exhibit-${exhibit.id}`}
                className={`flex scroll-mt-24 flex-col gap-3 rounded-lg border bg-surface p-4 transition-colors ${
                  isHighlighted ? 'border-accent ring-2 ring-accent/40' : 'border-border'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={statusVariant(exhibit.verificationStatus)}>
                      {exhibit.verificationStatus}
                    </Badge>
                    {exhibit.excerptMatchStatus ? (
                      <Badge variant={matchStatusVariant(exhibit.excerptMatchStatus)}>
                        {exhibit.excerptMatchStatus}
                      </Badge>
                    ) : null}
                    {exhibit.verificationNote ? (
                      <Badge variant="secondary">{exhibit.verificationNote}</Badge>
                    ) : null}
                    <Badge variant="outline">{signalTypeLabel(exhibit.signalType)}</Badge>
                    <code className="font-mono text-xs text-ink-muted tabular-nums">
                      sha256: {formatShortSha256(exhibit.snapshotSha256)}
                    </code>
                    {exhibit.httpStatus !== null ? (
                      <span className="font-mono text-xs text-ink-muted tabular-nums">
                        HTTP {exhibit.httpStatus}
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {exhibit.authorHandle ? (
                      <>
                        <Link
                          to="/u/$handle"
                          params={{ handle: exhibit.authorHandle }}
                          className="underline-offset-4 hover:text-ink hover:underline"
                        >
                          @{exhibit.authorHandle}
                        </Link>
                        {' · '}
                      </>
                    ) : null}
                    {formatUtcDate(exhibit.capturedAt)}
                  </span>
                </div>

                <blockquote className="border-l-2 border-border pl-3 text-sm leading-relaxed text-ink">
                  {exhibit.excerptText}
                </blockquote>

                {isMismatch ? (
                  <div className="flex flex-col gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      aria-expanded={mismatchExpanded}
                      className="w-fit"
                      onClick={() => toggleMismatch(exhibit.id)}
                    >
                      <span>
                        {mismatchExpanded
                          ? 'Hide fetched preview comparison'
                          : 'Compare fetched preview'}
                      </span>
                      {mismatchExpanded ? (
                        <ChevronUp className="size-3.5 text-ink-muted" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                      )}
                    </Button>
                    {mismatchExpanded ? (
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="flex flex-col gap-1 rounded-md border border-border bg-canvas p-3">
                          <span className="text-xs font-medium text-ink-muted">
                            Submitted excerpt
                          </span>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink">
                            {exhibit.excerptText}
                          </p>
                        </div>
                        <div className="flex flex-col gap-1 rounded-md border border-accent/30 bg-canvas p-3">
                          <span className="text-xs font-medium text-accent-ink">
                            Fetched preview
                          </span>
                          <p className="whitespace-pre-wrap text-xs leading-relaxed text-ink-muted">
                            {exhibit.fetchedPreview?.trim() || 'No fetched preview captured.'}
                          </p>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {safeUrl ? (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex max-w-full items-center gap-1 break-all text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
                    >
                      <span>{safeUrl}</span>
                      <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="font-mono text-xs text-ink-muted">Source URL omitted</span>
                  )}

                  {canVerify && onVerify ? (
                    <div className="flex items-center gap-2">
                      {exhibit.verificationStatus !== 'VERIFIED' ? (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busyId === exhibit.id}
                          onClick={() => handleVerify(exhibit.id, 'VERIFIED')}
                        >
                          Verify
                        </Button>
                      ) : null}
                      {exhibit.verificationStatus !== 'UNVERIFIED' ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === exhibit.id}
                          onClick={() => handleVerify(exhibit.id, 'UNVERIFIED')}
                        >
                          Mark Unverified
                        </Button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
