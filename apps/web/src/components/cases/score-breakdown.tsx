import { cn } from '@/lib/utils.ts';

interface ScoreBreakdownProps {
  evidence: number;
  market: number;
  moat: number;
  risk: number;
  composite: number;
  compact?: boolean;
  className?: string;
}

export function ScoreBreakdown({
  evidence,
  market,
  moat,
  risk,
  composite,
  compact = false,
  className,
}: ScoreBreakdownProps) {
  const safeComposite = Math.max(0, Math.min(100, Math.round(composite)));

  const metrics = [
    {
      label: 'Evidence',
      short: 'E',
      value: Math.max(0, Math.min(100, Math.round(evidence))),
      risk: false,
    },
    {
      label: 'Market',
      short: 'M',
      value: Math.max(0, Math.min(100, Math.round(market))),
      risk: false,
    },
    {
      label: 'Moat',
      short: 'Mo',
      value: Math.max(0, Math.min(100, Math.round(moat))),
      risk: false,
    },
    { label: 'Risk', short: 'R', value: Math.max(0, Math.min(100, Math.round(risk))), risk: true },
  ];

  if (compact) {
    return (
      <div
        className={cn(
          'flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-ink-muted tabular-nums',
          className,
        )}
      >
        <span className="font-semibold text-ink">
          Score {safeComposite}
          <span className="font-normal text-ink-muted">/100</span>
        </span>
        {metrics.map((metric) => (
          <span
            key={metric.short}
            className={metric.risk && metric.value >= 65 ? 'text-accent-ink' : 'text-ink-muted'}
          >
            {metric.short} {metric.value}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div
      data-slot="score-breakdown"
      className={cn(
        'grid gap-3 rounded-lg border border-border bg-surface p-4 sm:grid-cols-5',
        className,
      )}
    >
      <div className="flex flex-col justify-between gap-1 rounded-md border border-border bg-canvas p-3">
        <span className="text-xs font-medium text-ink-muted">Composite</span>
        <span className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
          {safeComposite}
          <span className="text-xs font-normal text-ink-muted">/100</span>
        </span>
      </div>
      {metrics.map((metric) => (
        <div
          key={metric.label}
          className="flex flex-col justify-between gap-2 rounded-md border border-border bg-canvas p-3"
        >
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-ink-muted">{metric.label}</span>
            <span
              className={cn(
                'font-mono text-sm font-semibold tabular-nums',
                metric.risk && metric.value >= 65 ? 'text-accent-ink' : 'text-ink',
              )}
            >
              {metric.value}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-sm bg-surface-elevated">
            <div
              className={metric.risk ? 'h-full bg-accent-solid' : 'h-full bg-ink'}
              style={{ width: `${metric.value}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
