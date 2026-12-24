import type { ChallengeBasis, ChallengeSeverity } from '@judexlabs/docket-protocol';
import { Link } from '@tanstack/react-router';
import { ChevronDown, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import type { ChallengeItem, ExhibitItem } from '@/lib/case/types.ts';
import { formatUtcDate, parseLinkedExhibitIds } from '@/lib/case/ui.ts';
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

interface ChallengeListProps {
  challenges: ReadonlyArray<ChallengeItem>;
  exhibits?: ReadonlyArray<ExhibitItem>;
  viewerId: string | null;
  viewerRole: 'user' | 'mod' | 'admin' | null;
  prefillChallenge?: {
    key: number;
    riskCode: string;
    severity: ChallengeSeverity;
    rationale: string;
  } | null;
  onResolve?: (challengeId: string) => Promise<void>;
  onConfirmFatal?: (challengeId: string) => Promise<void>;
  onAddChallenge?: (input: {
    basis: ChallengeBasis;
    riskCode: string;
    severity: ChallengeSeverity;
    rationale: string;
    linkedExhibitIds: string[];
  }) => Promise<void>;
}

const SEVERITIES: readonly ChallengeSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM'];

function severityVariant(severity: ChallengeSeverity) {
  if (severity === 'CRITICAL') {
    return 'accent' as const;
  }

  if (severity === 'HIGH') {
    return 'warn' as const;
  }

  return 'secondary' as const;
}

function challengeStatusVariant(status: ChallengeItem['status']) {
  if (status === 'ADDRESSED') {
    return 'pass' as const;
  }

  if (status === 'CONFIRMED_FATAL') {
    return 'accent' as const;
  }

  return 'outline' as const;
}

export function ChallengeList({
  challenges,
  exhibits = [],
  viewerId,
  viewerRole,
  prefillChallenge = null,
  onResolve,
  onConfirmFatal,
  onAddChallenge,
}: ChallengeListProps) {
  const [formOpen, setFormOpen] = useState(false);

  const [basis, setBasis] = useState<ChallengeBasis>('HYPOTHESIS');

  const [severity, setSeverity] = useState<ChallengeSeverity>('HIGH');

  const [riskCode, setRiskCode] = useState('');

  const [rationale, setRationale] = useState('');

  const [selectedExhibits, setSelectedExhibits] = useState<string[]>([]);

  const [busyId, setBusyId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);

  const [error, setError] = useState<string | null>(null);

  const lastPrefillKeyRef = useRef<number | null>(null);

  const canAddChallenge = Boolean(onAddChallenge);

  useEffect(() => {
    if (!prefillChallenge || !canAddChallenge) {
      return;
    }

    if (lastPrefillKeyRef.current === prefillChallenge.key) {
      return;
    }

    lastPrefillKeyRef.current = prefillChallenge.key;

    setBasis('HYPOTHESIS');

    setSeverity(prefillChallenge.severity);

    setRiskCode(prefillChallenge.riskCode);

    setRationale(prefillChallenge.rationale);

    setSelectedExhibits([]);

    setError(null);

    setFormOpen(true);
  }, [prefillChallenge, canAddChallenge]);

  const isModOrAdmin = viewerRole === 'mod' || viewerRole === 'admin';

  function toggleExhibit(id: string) {
    setSelectedExhibits((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }

  async function handleAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!onAddChallenge) {
      return;
    }

    if (basis === 'EVIDENCE' && selectedExhibits.length === 0) {
      setError('Select at least one exhibit for an EVIDENCE challenge.');

      return;
    }

    setSubmitting(true);

    setError(null);

    try {
      await onAddChallenge({
        basis,
        riskCode: riskCode.trim(),
        severity,
        rationale: rationale.trim(),
        linkedExhibitIds: basis === 'EVIDENCE' ? selectedExhibits : [],
      });

      setRiskCode('');

      setRationale('');

      setSelectedExhibits([]);

      setFormOpen(false);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to submit challenge.'));
    } finally {
      setSubmitting(false);
    }
  }

  async function runAction(id: string, action: (targetId: string) => Promise<void>) {
    setBusyId(id);

    setError(null);

    try {
      await action(id);
    } catch (err) {
      setError(extractErrorMessage(err, 'Action failed.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      id="challenges-section"
      aria-labelledby="challenges-heading"
      className="flex scroll-mt-24 flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="challenges-heading" className="text-xl font-semibold tracking-tight text-ink">
          Challenges
          <span className="ml-2 font-mono text-sm font-normal text-ink-muted tabular-nums">
            ({challenges.length})
          </span>
        </h2>
        {onAddChallenge ? (
          <Button variant="secondary" size="sm" onClick={() => setFormOpen((prev) => !prev)}>
            <Plus className="size-3.5" aria-hidden="true" />
            <span>{formOpen ? 'Cancel' : 'Add Challenge'}</span>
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

      {formOpen && onAddChallenge ? (
        <form
          onSubmit={handleAdd}
          className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-md border border-border bg-canvas p-0.5">
              <Button
                variant={basis === 'HYPOTHESIS' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setBasis('HYPOTHESIS')}
              >
                HYPOTHESIS
              </Button>
              <Button
                variant={basis === 'EVIDENCE' ? 'secondary' : 'ghost'}
                size="sm"
                onClick={() => setBasis('EVIDENCE')}
              >
                EVIDENCE
              </Button>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="gap-2">
                  <span>Severity: {severity}</span>
                  <ChevronDown className="size-3.5 text-ink-muted" aria-hidden="true" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {SEVERITIES.map((item) => (
                  <DropdownMenuItem key={item} onSelect={() => setSeverity(item)}>
                    {item}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Input
              required
              minLength={1}
              maxLength={80}
              value={riskCode}
              onChange={(event) => setRiskCode(event.target.value)}
              placeholder="RISK_CODE (e.g. DISTRIBUTION_FRICTION)"
              aria-label="Challenge risk code"
              className="sm:flex-1"
            />
          </div>

          <Textarea
            required
            minLength={10}
            value={rationale}
            onChange={(event) => setRationale(event.target.value)}
            placeholder="Describe the concrete objection and what evidence would falsify or resolve it."
            aria-label="Challenge rationale"
          />

          {basis === 'EVIDENCE' ? (
            <div className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3">
              <span className="text-xs font-medium text-ink-muted">
                Linked Exhibits (required for EVIDENCE challenges)
              </span>
              {exhibits.length === 0 ? (
                <p className="text-xs text-accent-ink">
                  Attach an exhibit first before filing an EVIDENCE-backed challenge.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {exhibits.map((exhibit) => (
                    <label key={exhibit.id} className="flex items-start gap-2 text-xs text-ink">
                      <input
                        type="checkbox"
                        checked={selectedExhibits.includes(exhibit.id)}
                        onChange={() => toggleExhibit(exhibit.id)}
                        className="mt-0.5 accent-accent-solid"
                      />
                      <span>
                        <code className="font-mono text-ink-muted">{exhibit.id}</code> —{' '}
                        {exhibit.excerptText.slice(0, 90)}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Challenge'}
            </Button>
          </div>
        </form>
      ) : null}

      {challenges.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-surface p-5 text-sm text-ink-muted">
          No challenges filed yet. Evidence-backed critical challenges block promotion to VIABLE.
        </div>
      ) : (
        <ul className="flex flex-col gap-3">
          {challenges.map((challenge) => {
            const linkedIds = parseLinkedExhibitIds(challenge.linkedExhibitIdsJson);

            const isChallenger = viewerId !== null && viewerId === challenge.authorId;

            const canResolve = challenge.status === 'OPEN' && (isModOrAdmin || isChallenger);

            const canConfirmFatal = challenge.status === 'OPEN' && isModOrAdmin;

            return (
              <li
                key={challenge.id}
                className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={challenge.basis === 'EVIDENCE' ? 'default' : 'secondary'}>
                      {challenge.basis}
                    </Badge>
                    <Badge variant={severityVariant(challenge.severity)}>
                      {challenge.severity}
                    </Badge>
                    <Badge variant={challengeStatusVariant(challenge.status)}>
                      {challenge.status}
                    </Badge>
                    <code className="font-mono text-xs font-medium text-ink">
                      {challenge.riskCode}
                    </code>
                  </div>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {challenge.authorHandle ? (
                      <>
                        <Link
                          to="/u/$handle"
                          params={{ handle: challenge.authorHandle }}
                          className="underline-offset-4 hover:text-ink hover:underline"
                        >
                          @{challenge.authorHandle}
                        </Link>
                        {' · '}
                      </>
                    ) : null}
                    {formatUtcDate(challenge.createdAt)}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-ink">{challenge.rationale}</p>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-ink-muted">
                    {linkedIds.length > 0
                      ? `Linked exhibits: ${linkedIds.join(', ')}`
                      : 'Hypothesis only — no linked exhibits'}
                  </span>
                  <div className="flex items-center gap-2">
                    {canResolve && onResolve ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyId === challenge.id}
                        onClick={() => runAction(challenge.id, onResolve)}
                      >
                        Mark Addressed
                      </Button>
                    ) : null}
                    {canConfirmFatal && onConfirmFatal ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busyId === challenge.id}
                        onClick={() => runAction(challenge.id, onConfirmFatal)}
                      >
                        Confirm Fatal
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
