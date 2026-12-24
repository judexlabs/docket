import { type PrecedentOutcome, validateExhibitUrl } from '@judexlabs/docket-protocol';
import { Link } from '@tanstack/react-router';
import { ChevronDown, ExternalLink, Plus } from 'lucide-react';
import { useState } from 'react';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import type { PrecedentItem } from '@/lib/case/types.ts';
import { formatUtcDate } from '@/lib/case/ui.ts';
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

interface PrecedentListProps {
  precedents: ReadonlyArray<PrecedentItem>;
  onAddPrecedent?: (input: {
    name: string;
    repoUrl?: string;
    liveUrl?: string;
    outcome: PrecedentOutcome;
    summary: string;
  }) => Promise<void>;
}

const OUTCOMES: readonly PrecedentOutcome[] = [
  'SHIPPED_ACTIVE',
  'SHIPPED_PIVOTED',
  'SHUTDOWN_CONFIRMED_KILL',
  'IN_PROGRESS',
];

function outcomeVariant(outcome: PrecedentOutcome) {
  if (outcome === 'SHIPPED_ACTIVE' || outcome === 'SHIPPED_PIVOTED') {
    return 'pass' as const;
  }

  if (outcome === 'SHUTDOWN_CONFIRMED_KILL') {
    return 'accent' as const;
  }

  return 'warn' as const;
}

export function PrecedentList({ precedents, onAddPrecedent }: PrecedentListProps) {
  const [formOpen, setFormOpen] = useState(false);

  const [name, setName] = useState('');

  const [outcome, setOutcome] = useState<PrecedentOutcome>('IN_PROGRESS');

  const [repoUrl, setRepoUrl] = useState('');

  const [liveUrl, setLiveUrl] = useState('');

  const [summary, setSummary] = useState('');

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  async function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!onAddPrecedent) {
      return;
    }

    const trimmedRepo = repoUrl.trim();

    const trimmedLive = liveUrl.trim();

    if (trimmedRepo) {
      const checked = validateExhibitUrl(trimmedRepo);

      if (!checked.ok) {
        setError(`Repository URL: ${checked.reason}`);

        return;
      }
    }

    if (trimmedLive) {
      const checked = validateExhibitUrl(trimmedLive);

      if (!checked.ok) {
        setError(`Live URL: ${checked.reason}`);

        return;
      }
    }

    setSubmitting(true);

    setError(null);

    try {
      await onAddPrecedent({
        name: name.trim(),
        repoUrl: trimmedRepo || undefined,
        liveUrl: trimmedLive || undefined,
        outcome,
        summary: summary.trim(),
      });

      setName('');

      setRepoUrl('');

      setLiveUrl('');

      setSummary('');

      setFormOpen(false);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to link precedent.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="precedents-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="precedents-heading" className="text-xl font-semibold tracking-tight text-ink">
          Precedents
          <span className="ml-2 font-mono text-sm font-normal text-ink-muted tabular-nums">
            ({precedents.length})
          </span>
        </h2>
        {onAddPrecedent ? (
          <Button variant="secondary" size="sm" onClick={() => setFormOpen((prev) => !prev)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{formOpen ? 'Cancel' : 'Link Precedent'}</span>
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

      {formOpen && onAddPrecedent ? (
        <form
          onSubmit={handleAdd}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              required
              minLength={1}
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Project or experiment name"
              aria-label="Precedent name"
              className="sm:flex-1"
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="w-fit gap-2">
                  <span>{outcome}</span>
                  <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {OUTCOMES.map((item) => (
                  <DropdownMenuItem key={item} onSelect={() => setOutcome(item)}>
                    {item}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              type="url"
              value={repoUrl}
              onChange={(event) => setRepoUrl(event.target.value)}
              placeholder="Optional repo URL (https://...)"
              aria-label="Precedent repository URL"
            />
            <Input
              type="url"
              value={liveUrl}
              onChange={(event) => setLiveUrl(event.target.value)}
              placeholder="Optional live URL (https://...)"
              aria-label="Precedent live URL"
            />
          </div>
          <Textarea
            required
            minLength={10}
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            placeholder="Summarize what happened when this idea shipped, pivoted, or shut down."
            aria-label="Precedent summary"
          />
          <p className="text-xs text-ink-muted">
            Moderator verification is required before non-moderator precedent submissions transition
            a case to PRECEDENT.
          </p>
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Linking...' : 'Save Precedent'}
            </Button>
          </div>
        </form>
      ) : null}

      {precedents.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-surface p-5 text-sm text-ink-muted">
          No precedents recorded yet. Moderator verification is required before non-moderator
          precedent submissions transition a case to PRECEDENT.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {precedents.map((precedent) => {
            const safeRepo =
              precedent.repoUrl && validateExhibitUrl(precedent.repoUrl).ok
                ? precedent.repoUrl
                : null;

            const safeLive =
              precedent.liveUrl && validateExhibitUrl(precedent.liveUrl).ok
                ? precedent.liveUrl
                : null;

            return (
              <li
                key={precedent.id}
                className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={outcomeVariant(precedent.outcome)}>{precedent.outcome}</Badge>
                    {precedent.verificationStatus === 'PENDING' ? (
                      <Badge variant="warn">PENDING VERIFICATION</Badge>
                    ) : precedent.verificationStatus === 'REJECTED' ? (
                      <Badge variant="accent">REJECTED</Badge>
                    ) : null}
                    <h3 className="text-sm font-semibold text-ink">{precedent.name}</h3>
                  </div>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {precedent.authorHandle ? (
                      <>
                        <Link
                          to="/u/$handle"
                          params={{ handle: precedent.authorHandle }}
                          className="underline-offset-4 hover:text-ink hover:underline"
                        >
                          @{precedent.authorHandle}
                        </Link>
                        {' · '}
                      </>
                    ) : null}
                    {formatUtcDate(precedent.createdAt)}
                  </span>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">{precedent.summary}</p>
                {safeRepo || safeLive ? (
                  <div className="flex flex-wrap items-center gap-4">
                    {safeRepo ? (
                      <a
                        href={safeRepo}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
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
                        className="inline-flex items-center gap-1 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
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
      )}
    </section>
  );
}
