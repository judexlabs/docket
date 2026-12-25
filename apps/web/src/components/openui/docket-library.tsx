import { Renderer, createLibrary, defineComponent } from '@openuidev/react-lang';
import { useEffect, useState } from 'react';
import { z } from 'zod/v4';
import { type DocketOpenUISpec, parseStoredOpenUISpec } from '../../lib/openui-spec.ts';
import { Badge } from '../ui/badge.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.tsx';
import { Separator } from '../ui/separator.tsx';
import {
  DraftReadinessCard,
  EvidenceLedgerTable,
  ExhibitReferenceCard,
  KillCriteriaList,
  NextExperimentCard,
} from './report-blocks.tsx';

export { DocketOpenUIActionsProvider } from './actions-context.tsx';

function verdictBadgeVariant(verdict: string) {
  if (verdict === 'VIABLE') {
    return 'pass' as const;
  }

  if (verdict === 'FATAL_KILL' || verdict === 'CHALLENGED') {
    return 'accent' as const;
  }

  return 'warn' as const;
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

let cachedDocketOpenUILibrary: ReturnType<typeof createLibrary> | null = null;

export function getDocketOpenUILibrary() {
  cachedDocketOpenUILibrary ??= createLibrary({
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

  return cachedDocketOpenUILibrary;
}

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
        library={getDocketOpenUILibrary()}
        response={resolvedProgram}
        isStreaming={isStreaming}
      />
    </div>
  );
}
