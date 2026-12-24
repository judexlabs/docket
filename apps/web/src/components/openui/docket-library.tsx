import { validateExhibitUrl } from '@judexlabs/docket-protocol';
import { Renderer, createLibrary, defineComponent } from '@openuidev/react-lang';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { z } from 'zod/v4';
import { type DocketOpenUISpec, parseStoredOpenUISpec } from '../../lib/openui-spec.ts';
import { Badge } from '../ui/badge.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.tsx';
import { Separator } from '../ui/separator.tsx';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../ui/table.tsx';

function verdictBadgeVariant(verdict: string) {
  if (verdict === 'VIABLE') {
    return 'pass' as const;
  }

  if (verdict === 'FATAL_KILL' || verdict === 'CHALLENGED') {
    return 'accent' as const;
  }

  return 'warn' as const;
}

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

const EvaluationReport = defineComponent({
  name: 'EvaluationReport',
  description: 'Root container for structured Docket evaluation output.',
  props: z.object({
    children: z.array(z.any()),
  }),
  component: ({ props, renderNode }) => (
    <div className="flex flex-col gap-4" data-slot="openui-evaluation-report">
      {props.children.map((child, index) => (
        <div key={index}>{renderNode(child)}</div>
      ))}
    </div>
  ),
});

const VerdictBanner = defineComponent({
  name: 'VerdictBanner',
  description:
    'Displays the structured evaluation verdict, panel role, composite score, and summary.',
  props: z.object({
    verdict: z.string(),
    role: z.string(),
    composite: z.number(),
    summary: z.string(),
    modelId: z.string().nullable().optional(),
    degradedReason: z.string().nullable().optional(),
  }),
  component: ({ props }) => (
    <Card className="border-border bg-surface">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={verdictBadgeVariant(props.verdict)}>{props.verdict}</Badge>
            <Badge variant="outline">{props.role}</Badge>
            {props.degradedReason ? (
              <Badge variant="secondary" className="text-ink-muted">
                Fallback: {props.degradedReason}
              </Badge>
            ) : null}
          </div>
          <span className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
            {Math.round(props.composite)}
            <span className="text-xs font-normal text-ink-muted">/100</span>
          </span>
        </div>
        <CardDescription className="text-ink">{props.summary}</CardDescription>
      </CardHeader>
      {props.modelId ? (
        <>
          <Separator />
          <CardContent className="pt-0">
            <p className="font-mono text-xs text-ink-muted">Model: {props.modelId}</p>
          </CardContent>
        </>
      ) : null}
    </Card>
  ),
});

const ScoreBreakdown = defineComponent({
  name: 'ScoreBreakdown',
  description: 'Displays the four evaluation score dimensions and composite score.',
  props: z.object({
    evidenceStrength: z.number(),
    marketSignal: z.number(),
    executionMoat: z.number(),
    survivalRisk: z.number(),
    composite: z.number(),
  }),
  component: ({ props }) => {
    const metrics = [
      { label: 'Evidence Strength', value: props.evidenceStrength, risk: false },
      { label: 'Market Signal', value: props.marketSignal, risk: false },
      { label: 'Execution Moat', value: props.executionMoat, risk: false },
      { label: 'Survival Risk', value: props.survivalRisk, risk: true },
    ];

    return (
      <Card className="bg-surface">
        <CardHeader>
          <CardTitle>Score Breakdown</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map((metric) => {
              const clamped = Math.max(0, Math.min(100, Math.round(metric.value)));

              return (
                <div
                  key={metric.label}
                  className="flex flex-col gap-2 rounded-md border border-border bg-canvas p-3"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-medium text-ink-muted">{metric.label}</span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        metric.risk && clamped >= 65 ? 'text-accent-ink' : 'text-ink'
                      }`}
                    >
                      {clamped}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-elevated">
                    <div
                      className={metric.risk ? 'h-full bg-accent-solid' : 'h-full bg-ink'}
                      style={{ width: `${clamped}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    );
  },
});

const KillCriteriaList = defineComponent({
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
  component: ({ props }) => (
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
                  <Badge variant="outline" className="ml-auto">
                    {item.status}
                  </Badge>
                </div>
                <p className="text-sm leading-relaxed text-ink-muted">{item.statement}</p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  ),
});

const EvidenceLedgerTable = defineComponent({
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
  component: ({ props }) => (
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
                  {entry.linkedExhibitIds.length > 0 ? entry.linkedExhibitIds.join(', ') : '—'}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  ),
});

const ExhibitReferenceCard = defineComponent({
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

const DraftReadinessCard = defineComponent({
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

const NextExperimentCard = defineComponent({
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

export const docketOpenUILibrary = createLibrary({
  root: 'EvaluationReport',
  components: [
    EvaluationReport,
    VerdictBanner,
    ScoreBreakdown,
    KillCriteriaList,
    EvidenceLedgerTable,
    ExhibitReferenceCard,
    DraftReadinessCard,
    NextExperimentCard,
  ],
});

interface DocketOpenUIRendererProps {
  spec?: DocketOpenUISpec | null;
  response?: string | null;
  isStreaming?: boolean;
  className?: string;
}

export function DocketOpenUIRenderer({
  spec,
  response,
  isStreaming = false,
  className,
}: DocketOpenUIRendererProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const resolvedProgram = (() => {
    if (spec) {
      return spec.openuiLang;
    }

    if (!response) {
      return null;
    }

    const parsedSpec = parseStoredOpenUISpec(response);

    if (parsedSpec) {
      return parsedSpec.openuiLang;
    }

    return response.trim().startsWith('root =') ? response : null;
  })();

  if (!mounted || !resolvedProgram) {
    return (
      <div className={className} data-slot="openui-placeholder">
        {resolvedProgram ? (
          <p className="text-sm text-ink-muted">Loading evaluation report...</p>
        ) : (
          <p className="text-sm text-ink-muted">No structured evaluation available.</p>
        )}
      </div>
    );
  }

  return (
    <div className={className} data-slot="openui-renderer">
      <Renderer
        library={docketOpenUILibrary}
        response={resolvedProgram}
        isStreaming={isStreaming}
      />
    </div>
  );
}
