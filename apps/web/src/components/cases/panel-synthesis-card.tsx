import { type PanelSynthesis, PanelSynthesisSchema } from '@judexlabs/docket-protocol';
import { formatUtcDate } from '@/lib/case/ui.ts';
import { Badge } from '../ui/badge.tsx';
import { Button } from '../ui/button.tsx';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card.tsx';

export interface PanelRunItem {
  id: string;
  caseId: string;
  status: string;
  seatsCompleted: number;
  seatsTotal: number;
  consensusVerdict: string | null;
  synthesisJson: string | null;
  errorMessage: string | null;
  createdAt: number;
  completedAt: number | null;
}

interface PanelSynthesisCardProps {
  run: PanelRunItem;
  onPromoteKillCriterion?: (item: {
    code: string;
    severity: string;
    statement: string;
    status: string;
  }) => void;
}

function runStatusVariant(status: string) {
  if (status === 'COMPLETED') {
    return 'pass' as const;
  }

  if (status === 'PARTIAL' || status === 'RUNNING' || status === 'QUEUED') {
    return 'warn' as const;
  }

  return 'accent' as const;
}

function verdictVariant(verdict: string | null) {
  if (verdict === 'VIABLE') {
    return 'pass' as const;
  }

  if (verdict === 'FATAL_KILL' || verdict === 'CHALLENGED') {
    return 'accent' as const;
  }

  return 'warn' as const;
}

function parseSynthesis(raw: string | null) {
  if (!raw) {
    return null as PanelSynthesis | null;
  }

  try {
    const parsed = PanelSynthesisSchema.safeParse(JSON.parse(raw));

    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function PanelSynthesisCard({ run, onPromoteKillCriterion }: PanelSynthesisCardProps) {
  const synthesis = parseSynthesis(run.synthesisJson);

  return (
    <Card className="border-border bg-surface" data-slot="panel-synthesis-card">
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>4-Seat Blind Panel</CardTitle>
            <Badge variant={runStatusVariant(run.status)}>{run.status}</Badge>
            {run.consensusVerdict ? (
              <Badge variant={verdictVariant(run.consensusVerdict)}>{run.consensusVerdict}</Badge>
            ) : null}
          </div>
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            {run.seatsCompleted}/{run.seatsTotal} seats · {formatUtcDate(run.createdAt)}
          </span>
        </div>
        {run.status === 'QUEUED' || run.status === 'RUNNING' ? (
          <CardDescription className="text-ink-muted">
            Seats run independently without seeing sibling outputs. Synthesis updates when seats
            finish.
          </CardDescription>
        ) : null}
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {synthesis ? (
          <>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-md border border-border bg-canvas p-3">
                <p className="text-xs font-medium text-ink-muted">Mean Composite</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {synthesis.scoreSpread.meanComposite}
                </p>
              </div>
              <div className="rounded-md border border-border bg-canvas p-3">
                <p className="text-xs font-medium text-ink-muted">Score Range</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {synthesis.scoreSpread.minComposite}–{synthesis.scoreSpread.maxComposite}
                </p>
              </div>
              <div className="rounded-md border border-border bg-canvas p-3">
                <p className="text-xs font-medium text-ink-muted">Std Dev</p>
                <p className="mt-1 font-mono text-lg font-semibold text-ink tabular-nums">
                  {synthesis.scoreSpread.stdDev}
                </p>
              </div>
              <div className="rounded-md border border-border bg-canvas p-3">
                <p className="text-xs font-medium text-ink-muted">Verdict Split</p>
                <p className="mt-1 font-mono text-xs text-ink tabular-nums">
                  V:{synthesis.verdictCounts.VIABLE} · C:{synthesis.verdictCounts.CHALLENGED} · K:
                  {synthesis.verdictCounts.FATAL_KILL} · N:{synthesis.verdictCounts.NEEDS_EVIDENCE}
                </p>
              </div>
            </div>

            {synthesis.consensusPoints.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <h3 className="text-xs font-semibold text-ink">Consensus</h3>
                <ul className="list-disc space-y-1 pl-4 text-sm text-ink-muted">
                  {synthesis.consensusPoints.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {synthesis.dissentPoints.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold text-ink">Dissent & Divergence</h3>
                <ul className="flex flex-col gap-2">
                  {synthesis.dissentPoints.map((point) => (
                    <li
                      key={`${point.topic}-${point.summary}`}
                      className={
                        point.fatalDissent
                          ? 'rounded-md border border-accent/40 bg-accent/10 p-3'
                          : 'rounded-md border border-border bg-canvas p-3'
                      }
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-ink">{point.topic}</span>
                        {point.fatalDissent ? <Badge variant="accent">Fatal Dissent</Badge> : null}
                        <span className="font-mono text-xs text-ink-muted">
                          {point.roles.join(', ')}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-ink-muted">{point.summary}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {synthesis.topKillCriteria.length > 0 ? (
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-semibold text-ink">Top Kill Criteria</h3>
                <ul className="flex flex-col gap-2">
                  {synthesis.topKillCriteria.map((item) => (
                    <li
                      key={`${item.code}-${item.statement}`}
                      className="flex flex-col gap-1.5 rounded-md border border-border bg-canvas p-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant={
                            item.severity === 'CRITICAL'
                              ? 'accent'
                              : item.severity === 'HIGH'
                                ? 'warn'
                                : 'secondary'
                          }
                        >
                          {item.severity}
                        </Badge>
                        <code className="font-mono text-xs font-medium text-ink">{item.code}</code>
                        {onPromoteKillCriterion ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="ml-auto"
                            onClick={() => onPromoteKillCriterion(item)}
                          >
                            File as Challenge
                          </Button>
                        ) : null}
                      </div>
                      <p className="text-sm text-ink-muted">{item.statement}</p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        ) : null}

        {run.errorMessage ? (
          <p className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-xs text-accent-ink">
            {run.errorMessage}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
