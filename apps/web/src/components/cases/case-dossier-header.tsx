import type { LifecycleState, QualityTier } from '@judexlabs/docket-protocol';
import { Link } from '@tanstack/react-router';
import { ArrowBigDown, ArrowBigUp, ArrowLeft, RotateCcw } from 'lucide-react';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import { formatUtcDate, lifecycleBadgeVariant, qualityTierLabel } from '@/lib/case/ui.ts';
import { DismissCaseDialog, EditCaseDialog, HideCaseDialog } from './case-action-dialogs.tsx';
import { CaseExportMenu } from './case-export-menu.tsx';

interface CaseDossierHeaderProps {
  slug: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  bodyJson: string;
  bodyText: string;
  authorHandle: string;
  createdAt: number;
  editedAt: number | null;
  hiddenAt: number | null;
  dismissReason: string | null;
  lifecycleState: LifecycleState;
  qualityTier: QualityTier;
  verifiedExhibitCount: number;
  voteScore: number;
  viewerVote: -1 | 0 | 1;
  signedIn: boolean;
  canEdit: boolean;
  canDismiss: boolean;
  canHide: boolean;
  canReopen: boolean;
  actionBusy: boolean;
  editOpen: boolean;
  onEditOpenChange: (open: boolean) => void;
  dismissOpen: boolean;
  onDismissOpenChange: (open: boolean) => void;
  hideOpen: boolean;
  onHideOpenChange: (open: boolean) => void;
  onVote: (clicked: -1 | 1) => Promise<void>;
  onUpdateCase: (input: {
    title?: string;
    oneLiner?: string;
    targetPersona?: string;
    category?: string;
    bodyJson?: Record<string, unknown>;
  }) => Promise<void>;
  onDismiss: (reason?: string) => Promise<void>;
  onHideCase: (reason: string) => Promise<void>;
  onReopen: () => Promise<void>;
}

export function CaseDossierHeader(props: CaseDossierHeaderProps) {
  return (
    <>
      <div className="flex flex-col gap-4 border-b border-border pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>All Cases</span>
          </Link>
          <span className="font-mono text-xs text-ink-muted tabular-nums">
            <Link
              to="/u/$handle"
              params={{ handle: props.authorHandle }}
              className="underline-offset-4 hover:text-ink hover:underline"
            >
              @{props.authorHandle}
            </Link>{' '}
            · filed {formatUtcDate(props.createdAt)}
            {props.editedAt ? ` · edited ${formatUtcDate(props.editedAt)}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={lifecycleBadgeVariant(props.lifecycleState)}>
            {props.lifecycleState}
          </Badge>
          <Badge variant={props.verifiedExhibitCount === 0 ? 'outline' : 'secondary'}>
            {qualityTierLabel(props.qualityTier)}
          </Badge>
          <Badge variant="outline">{props.category}</Badge>
        </div>

        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-tight text-ink">{props.title}</h1>
            <p className="max-w-3xl text-base leading-relaxed text-ink-muted">{props.oneLiner}</p>
            <p className="text-xs text-ink-muted">Target persona: {props.targetPersona}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5">
              <Button
                variant={props.viewerVote === 1 ? 'secondary' : 'ghost'}
                size="sm"
                aria-label={props.viewerVote === 1 ? 'Withdraw upvote' : 'Upvote case'}
                aria-pressed={props.viewerVote === 1}
                className={props.viewerVote === 1 ? 'text-pass' : undefined}
                disabled={!props.signedIn || props.actionBusy}
                onClick={() => props.onVote(1)}
              >
                <ArrowBigUp className="size-4" aria-hidden="true" />
              </Button>
              <span className="min-w-8 px-1 text-center font-mono text-sm font-semibold text-ink tabular-nums">
                {props.voteScore}
              </span>
              <Button
                variant={props.viewerVote === -1 ? 'secondary' : 'ghost'}
                size="sm"
                aria-label={props.viewerVote === -1 ? 'Withdraw downvote' : 'Downvote case'}
                aria-pressed={props.viewerVote === -1}
                className={props.viewerVote === -1 ? 'text-accent-ink' : undefined}
                disabled={!props.signedIn || props.actionBusy}
                onClick={() => props.onVote(-1)}
              >
                <ArrowBigDown className="size-4" aria-hidden="true" />
              </Button>
            </div>

            {props.hiddenAt === null ? <CaseExportMenu slug={props.slug} /> : null}

            {props.canEdit ? (
              <EditCaseDialog
                open={props.editOpen}
                onOpenChange={props.onEditOpenChange}
                lifecycleState={props.lifecycleState}
                initialTitle={props.title}
                initialOneLiner={props.oneLiner}
                initialTargetPersona={props.targetPersona}
                initialCategory={props.category}
                initialBodyJson={props.bodyJson}
                initialBodyText={props.bodyText}
                onSave={props.onUpdateCase}
              />
            ) : null}

            {props.canDismiss ? (
              <DismissCaseDialog
                open={props.dismissOpen}
                onOpenChange={props.onDismissOpenChange}
                busy={props.actionBusy}
                onConfirm={props.onDismiss}
              />
            ) : null}

            {props.canHide ? (
              <HideCaseDialog
                open={props.hideOpen}
                onOpenChange={props.onHideOpenChange}
                busy={props.actionBusy}
                onConfirm={props.onHideCase}
              />
            ) : null}

            {props.canReopen ? (
              <Button
                variant="secondary"
                size="sm"
                disabled={props.actionBusy}
                onClick={props.onReopen}
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>Reopen</span>
              </Button>
            ) : null}
          </div>
        </div>

        {!props.signedIn ? (
          <p className="text-xs text-ink-muted">
            <Link
              to="/sign-in"
              search={{ redirect: `/cases/${props.slug}` }}
              className="text-accent-ink underline underline-offset-4"
            >
              Sign in
            </Link>{' '}
            to vote, attach exhibits, run AI evaluations, raise challenges, or comment.
          </p>
        ) : null}
      </div>

      {props.hiddenAt !== null ? (
        <div
          role="status"
          className="rounded-md border border-warn/35 bg-warn/10 px-4 py-3 text-sm text-warn"
        >
          This case is hidden from public listings (visible to moderators only).
        </div>
      ) : null}

      {props.lifecycleState === 'DISMISSED' && props.dismissReason?.trim() ? (
        <div
          role="status"
          className="rounded-md border border-accent/35 bg-accent/10 px-4 py-3 text-sm text-ink"
        >
          <span className="font-semibold text-accent-ink">Dismissed to Kill Log: </span>
          <span>{props.dismissReason}</span>
        </div>
      ) : null}
    </>
  );
}
