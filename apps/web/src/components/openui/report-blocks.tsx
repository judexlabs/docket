import { validateExhibitUrl } from '@judexlabs/docket-protocol';
import { defineComponent } from '@openuidev/react-lang';
import { ExternalLink } from 'lucide-react';
import { z } from 'zod/v4';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx';
import { useDocketOpenUIActions } from './actions-context.tsx';

function severityBadgeVariant(severity: string) {
  if (severity === 'CRITICAL') {
    return 'accent' as const;
  }

  if (severity === 'HIGH') {
    return 'warn' as const;
  }

  return 'secondary' as const;
}

function tierBadgeVariant(tier: string) {
  if (tier === 'VERIFIED_FACT') {
    return 'pass' as const;
  }

  if (tier === 'COMPUTED') {
    return 'outline' as const;
  }

  if (tier === 'INFERENCE') {
    return 'warn' as const;
  }

  return 'accent' as const;
}

function readinessBadgeVariant(readiness: string) {
  if (readiness === 'READY') {
    return 'pass' as const;
  }

  if (readiness === 'NEEDS_EVIDENCE') {
    return 'warn' as const;
  }

  return 'accent' as const;
}

export const KillCriteriaList = defineComponent({
  name: 'KillCriteriaList',
  description: 'Lists falsifiable kill criteria with severity and status.',
  props: z.object({
    items: z.array(
      z.object({
        code: z.string(),
        severity: z.string(),
        statement: z.string(),
        status: z.string(),
      }),
    ),
  }),
  component: ({ props }) => {
    const { onPromoteKillCriterion } = useDocketOpenUIActions();

    return (
      <Card className="bg-surface">
        <CardHeader>
          <CardTitle>Kill Criteria</CardTitle>
        </CardHeader>
        <CardContent>
          {props.items.length === 0 ? (
            <p className="text-sm text-ink-muted">No kill criteria recorded.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {props.items.map((item) => (
                <li
                  key={`${item.code}-${item.statement}`}
                  className="flex flex-col gap-1.5 rounded-md border border-border bg-canvas p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={severityBadgeVariant(item.severity)}>{item.severity}</Badge>
                    <code className="font-mono text-xs font-medium text-ink">{item.code}</code>
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{item.status}</Badge>
                      {onPromoteKillCriterion ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onPromoteKillCriterion(item)}
                        >
                          File as Challenge
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <p className="text-sm leading-relaxed text-ink-muted">{item.statement}</p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    );
  },
});

export const EvidenceLedgerTable = defineComponent({
  name: 'EvidenceLedgerTable',
  description: 'Renders the claim-to-exhibit evidence ledger table.',
  props: z.object({
    entries: z.array(
      z.object({
        tier: z.string(),
        claim: z.string(),
        linkedExhibitIds: z.array(z.string()),
      }),
    ),
  }),
  component: ({ props }) => {
    const { onFocusExhibit } = useDocketOpenUIActions();

    return (
      <Card className="bg-surface">
        <CardHeader>
          <CardTitle>Evidence Ledger</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tier</TableHead>
                <TableHead>Claim</TableHead>
                <TableHead>Exhibits</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {props.entries.map((entry, index) => (
                <TableRow key={`${entry.tier}-${index}`}>
                  <TableCell className="align-top">
                    <Badge variant={tierBadgeVariant(entry.tier)}>{entry.tier}</Badge>
                  </TableCell>
                  <TableCell className="whitespace-normal text-sm leading-relaxed text-ink">
                    {entry.claim}
                  </TableCell>
                  <TableCell className="align-top font-mono text-xs text-ink-muted">
                    {entry.linkedExhibitIds.length > 0 ? (
                      onFocusExhibit ? (
                        <div className="flex flex-wrap gap-1.5">
                          {entry.linkedExhibitIds.map((id) => (
                            <button
                              key={id}
                              type="button"
                              onClick={() => onFocusExhibit(id)}
                              className="cursor-pointer rounded-sm font-mono text-xs text-accent-ink underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                            >
                              {id}
                            </button>
                          ))}
                        </div>
                      ) : (
                        entry.linkedExhibitIds.join(', ')
                      )
                    ) : (
                      '—'
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    );
  },
});

export const ExhibitReferenceCard = defineComponent({
  name: 'ExhibitReferenceCard',
  description: 'Displays a single referenced external exhibit excerpt and verification status.',
  props: z.object({
    id: z.string(),
    signalType: z.string(),
    sourceUrl: z.string(),
    excerptText: z.string(),
    verificationStatus: z.string(),
  }),
  component: ({ props }) => {
    const safeUrl = validateExhibitUrl(props.sourceUrl).ok ? props.sourceUrl : null;

    return (
      <Card className="bg-surface">
        <CardHeader className="gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <code className="font-mono text-xs text-ink-muted">{props.id}</code>
            <Badge variant="outline">{props.signalType}</Badge>
            <Badge variant={props.verificationStatus === 'VERIFIED' ? 'pass' : 'secondary'}>
              {props.verificationStatus}
            </Badge>
          </div>
          {safeUrl ? (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-1 text-xs font-medium text-accent-ink underline-offset-4 hover:underline"
            >
              <span>{safeUrl}</span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          ) : (
            <span className="font-mono text-xs text-ink-muted">Source URL omitted</span>
          )}
        </CardHeader>
        <CardContent>
          <blockquote className="border-l-2 border-border pl-3 text-sm leading-relaxed text-ink-muted">
            {props.excerptText}
          </blockquote>
        </CardContent>
      </Card>
    );
  },
});

export const DraftReadinessCard = defineComponent({
  name: 'DraftReadinessCard',
  description:
    'Displays score-free draft readiness, missing signals, weak assumptions, and search queries.',
  props: z.object({
    readiness: z.string(),
    summary: z.string(),
    missingSignals: z.array(z.string()),
    weakAssumptions: z.array(z.string()),
    suggestedSearchQueries: z.array(z.string()),
    modelId: z.string().nullable().optional(),
    degradedReason: z.string().nullable().optional(),
  }),
  component: ({ props }) => (
    <Card className="border-border bg-surface">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={readinessBadgeVariant(props.readiness)}>{props.readiness}</Badge>
          {props.degradedReason ? (
            <Badge variant="secondary" className="text-ink-muted">
              Fallback: {props.degradedReason}
            </Badge>
          ) : null}
        </div>
        <CardDescription className="text-ink">{props.summary}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {props.missingSignals.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold text-ink">Missing Signals</p>
            <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
              {props.missingSignals.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {props.weakAssumptions.length > 0 ? (
          <div className="flex flex-col gap-1">
            <p className="text-xs font-semibold text-ink">Weak Assumptions</p>
            <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
              {props.weakAssumptions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {props.suggestedSearchQueries.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-xs font-semibold text-ink">Suggested Search Queries</p>
            <div className="flex flex-wrap gap-1.5">
              {props.suggestedSearchQueries.map((query) => (
                <code
                  key={query}
                  className="rounded-md border border-border bg-canvas px-2 py-1 font-mono text-xs text-ink"
                >
                  {query}
                </code>
              ))}
            </div>
          </div>
        ) : null}
        {props.modelId ? (
          <p className="font-mono text-xs text-ink-muted">Model: {props.modelId}</p>
        ) : null}
      </CardContent>
    </Card>
  ),
});

export const NextExperimentCard = defineComponent({
  name: 'NextExperimentCard',
  description: 'Presents the next concrete falsification experiment with pass and kill thresholds.',
  props: z.object({
    title: z.string(),
    hypothesis: z.string(),
    successMetric: z.string(),
    falsificationThreshold: z.string(),
  }),
  component: ({ props }) => (
    <Card className="border-accent/35 bg-surface">
      <CardHeader>
        <CardTitle className="text-ink">Next Falsification Experiment: {props.title}</CardTitle>
        <CardDescription className="text-ink-muted">{props.hypothesis}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-md border border-pass/30 bg-pass/10 p-3">
          <p className="text-xs font-medium text-pass">Success Metric</p>
          <p className="mt-1 text-sm leading-relaxed text-ink">{props.successMetric}</p>
        </div>
        <div className="rounded-md border border-accent/35 bg-accent/10 p-3">
          <p className="text-xs font-medium text-accent-ink">Falsification Threshold</p>
          <p className="mt-1 text-sm leading-relaxed text-ink">{props.falsificationThreshold}</p>
        </div>
      </CardContent>
    </Card>
  ),
});
