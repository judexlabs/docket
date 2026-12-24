import { Link } from '@tanstack/react-router';
import { AlertCircle, ArrowBigUp, MessageSquare, ShieldAlert } from 'lucide-react';
import type { CaseSummaryItem } from '@/lib/case/types.ts';
import { formatUtcDate, lifecycleBadgeVariant, qualityTierLabel } from '@/lib/case/ui.ts';
import { Badge } from '../ui/badge.tsx';
import { ScoreBreakdown } from './score-breakdown.tsx';

interface CaseCardProps {
  item: CaseSummaryItem;
}

export function CaseCard({ item }: CaseCardProps) {
  const isUnverified = item.verifiedExhibitCount === 0;

  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5 transition-[border-color] hover:border-ink-muted/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={lifecycleBadgeVariant(item.lifecycleState)}>{item.lifecycleState}</Badge>
          <Badge variant={isUnverified ? 'outline' : 'secondary'}>
            {qualityTierLabel(item.qualityTier)}
          </Badge>
          <span className="font-mono text-xs text-ink-muted">{item.category}</span>
        </div>
        <span className="font-mono text-xs text-ink-muted tabular-nums">
          <Link
            to="/u/$handle"
            params={{ handle: item.authorHandle }}
            className="underline-offset-4 hover:text-ink hover:underline"
          >
            @{item.authorHandle}
          </Link>{' '}
          · {formatUtcDate(item.createdAt)}
        </span>
      </div>

      <div className="flex flex-col gap-1.5">
        <h2 className="text-lg font-semibold leading-snug tracking-tight text-ink">
          <Link
            to="/cases/$slug"
            params={{ slug: item.slug }}
            className="underline-offset-4 hover:text-accent-ink hover:underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {item.title}
          </Link>
        </h2>
        <p className="text-sm leading-relaxed text-ink-muted">{item.oneLiner}</p>
        <p className="text-xs text-ink-muted">Persona: {item.targetPersona}</p>
      </div>

      {item.lifecycleState === 'DISMISSED' && item.dismissReason?.trim() ? (
        <p className="line-clamp-2 rounded-sm border border-accent/25 bg-accent/5 px-2.5 py-1.5 text-xs leading-relaxed text-ink">
          <span className="font-medium text-accent-ink">Dismissed reason: </span>
          {item.dismissReason}
        </p>
      ) : null}

      {isUnverified ? (
        <p className="inline-flex w-fit items-center gap-1.5 rounded-sm border border-warn/30 bg-warn/10 px-2 py-1 text-xs font-medium text-warn">
          <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
          <span>Unverified — no verified exhibits yet</span>
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
        <ScoreBreakdown
          evidence={item.scoreEvidence}
          market={item.scoreMarket}
          moat={item.scoreMoat}
          risk={item.scoreRisk}
          composite={item.scoreComposite}
          compact
        />
        <div className="flex flex-wrap items-center gap-4 font-mono text-xs text-ink-muted tabular-nums">
          <span className="inline-flex items-center gap-1" title="Verified / total exhibits">
            {item.verifiedExhibitCount}/{item.exhibitCount} exhibits
          </span>
          <span className="inline-flex items-center gap-1" title="Challenges">
            <ShieldAlert className="size-3.5" aria-hidden="true" />
            {item.challengeCount}
          </span>
          <span className="inline-flex items-center gap-1" title="Comments">
            <MessageSquare className="size-3.5" aria-hidden="true" />
            {item.commentCount}
          </span>
          <span className="inline-flex items-center gap-1 text-ink" title="Community vote score">
            <ArrowBigUp className="size-3.5" aria-hidden="true" />
            {item.voteScore}
          </span>
        </div>
      </div>
    </article>
  );
}
