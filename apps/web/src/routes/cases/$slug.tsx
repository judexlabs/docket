import type {
  ChallengeBasis,
  ChallengeSeverity,
  LifecycleState,
  PanelRole,
  PrecedentOutcome,
  QualityTier,
  SignalType,
} from '@judexlabs/docket-protocol';
import { Link, createFileRoute } from '@tanstack/react-router';
import { ArrowBigDown, ArrowBigUp, ArrowLeft, RotateCcw, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AiPanelSection } from '@/components/cases/ai-panel-section.tsx';
import { ChallengeList } from '@/components/cases/challenge-list.tsx';
import { CommentThread } from '@/components/cases/comment-thread.tsx';
import { ExhibitList } from '@/components/cases/exhibit-list.tsx';
import { PrecedentList } from '@/components/cases/precedent-list.tsx';
import { ScoreBreakdown } from '@/components/cases/score-breakdown.tsx';
import { TiptapJsonViewer } from '@/components/editor/tiptap-editor.tsx';
import { Badge } from '@/components/ui/badge.tsx';
import { Button } from '@/components/ui/button.tsx';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import type {
  ChallengeItem,
  CommentItem,
  EvaluationItem,
  ExhibitItem,
  PrecedentItem,
} from '@/lib/case/types.ts';
import { formatUtcDate, lifecycleBadgeVariant, qualityTierLabel } from '@/lib/case/ui.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import { loadCaseBySlug } from '@/server/web-loaders.ts';

type DossierData = NonNullable<Awaited<ReturnType<typeof loadCaseBySlug>>['dossier']>;

const DISMISSIBLE_STATES = new Set<string>(['FILED', 'EXAMINING', 'CHALLENGED', 'VIABLE']);

function CaseDossierPage() {
  const loaderData = Route.useLoaderData();

  const [dossier, setDossier] = useState<DossierData | null>(loaderData.dossier);

  const [dismissOpen, setDismissOpen] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDossier(loaderData.dossier);

    setError(null);
  }, [loaderData]);

  if (!loaderData.found || !dossier) {
    return (
      <section className="flex flex-col items-start gap-4 py-12">
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Case not found</h1>
        <p className="text-sm text-ink-muted">
          This docket record does not exist or is currently unavailable.
        </p>
        <Button asChild variant="outline">
          <Link to="/">
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>Back to Cases</span>
          </Link>
        </Button>
      </section>
    );
  }

  const viewer = loaderData.viewer;

  const isModOrAdmin = viewer?.role === 'mod' || viewer?.role === 'admin';

  const isAuthor = viewer !== null && viewer.id === dossier.authorId;

  const lifecycleState = dossier.lifecycleState as LifecycleState;

  const qualityTier = dossier.qualityTier as QualityTier;

  const canDismiss = (isAuthor || isModOrAdmin) && DISMISSIBLE_STATES.has(lifecycleState);

  const canReopen = isModOrAdmin && lifecycleState === 'DISMISSED';

  async function refreshDossier(byokKey?: string) {
    const rpc = createDocketRpcClient({
      headers: byokKey ? { 'x-ai-api-key': byokKey } : undefined,
    });

    const latest = await rpc.cases.getBySlug({ slug: dossier!.slug });

    setDossier(latest);
  }

  async function handleVote(value: -1 | 1) {
    setActionBusy(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.vote({ caseId: dossier!.id, value });

      await refreshDossier();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record vote.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDismiss() {
    setActionBusy(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.dismiss({ caseId: dossier!.id });

      setDismissOpen(false);

      await refreshDossier();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to dismiss case.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReopen() {
    setActionBusy(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.reopen({ caseId: dossier!.id });

      await refreshDossier();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to reopen case.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleAddExhibit(input: {
    signalType: SignalType;
    sourceUrl: string;
    excerptText: string;
  }) {
    const rpc = createDocketRpcClient();

    await rpc.exhibits.add({ caseId: dossier!.id, ...input });

    await refreshDossier();
  }

  async function handleVerifyExhibit(exhibitId: string, status: 'VERIFIED' | 'UNVERIFIED') {
    const rpc = createDocketRpcClient();

    await rpc.exhibits.verify({ exhibitId, verificationStatus: status });

    await refreshDossier();
  }

  async function handleAddChallenge(input: {
    basis: ChallengeBasis;
    riskCode: string;
    severity: ChallengeSeverity;
    rationale: string;
    linkedExhibitIds: string[];
  }) {
    const rpc = createDocketRpcClient();

    await rpc.challenges.add({ caseId: dossier!.id, ...input });

    await refreshDossier();
  }

  async function handleResolveChallenge(challengeId: string) {
    const rpc = createDocketRpcClient();

    await rpc.challenges.resolve({ challengeId });

    await refreshDossier();
  }

  async function handleConfirmFatal(challengeId: string) {
    const rpc = createDocketRpcClient();

    await rpc.challenges.confirmFatal({ challengeId });

    await refreshDossier();
  }

  async function handleAddPrecedent(input: {
    name: string;
    repoUrl?: string;
    liveUrl?: string;
    outcome: PrecedentOutcome;
    summary: string;
  }) {
    const rpc = createDocketRpcClient();

    await rpc.precedents.add({ caseId: dossier!.id, ...input });

    await refreshDossier();
  }

  async function handleAddComment(input: { bodyJson: Record<string, unknown>; parentId?: string }) {
    const rpc = createDocketRpcClient();

    await rpc.comments.add({ caseId: dossier!.id, ...input });

    await refreshDossier();
  }

  async function handleTriggerEvaluation(panelRole: PanelRole, byokKey: string) {
    const rpc = createDocketRpcClient({
      headers: byokKey ? { 'x-ai-api-key': byokKey } : undefined,
    });

    await rpc.evaluations.trigger({ caseId: dossier!.id, panelRole });

    await refreshDossier();
  }

  return (
    <article className="flex flex-col gap-8">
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
            @{dossier.authorHandle} · filed {formatUtcDate(dossier.createdAt)}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={lifecycleBadgeVariant(lifecycleState)}>{lifecycleState}</Badge>
          <Badge variant={dossier.verifiedExhibitCount === 0 ? 'outline' : 'secondary'}>
            {qualityTierLabel(qualityTier)}
          </Badge>
          <Badge variant="outline">{dossier.category}</Badge>
        </div>

        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-start">
          <div className="flex flex-col gap-2">
            <h1 className="text-3xl font-semibold tracking-tight text-ink">{dossier.title}</h1>
            <p className="max-w-3xl text-base leading-relaxed text-ink-muted">{dossier.oneLiner}</p>
            <p className="text-xs text-ink-muted">Target persona: {dossier.targetPersona}</p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-border bg-surface p-0.5">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Upvote case"
                disabled={!viewer || actionBusy}
                onClick={() => handleVote(1)}
              >
                <ArrowBigUp className="size-4" aria-hidden="true" />
              </Button>
              <span className="min-w-8 px-1 text-center font-mono text-sm font-semibold text-ink tabular-nums">
                {dossier.voteScore}
              </span>
              <Button
                variant="ghost"
                size="sm"
                aria-label="Downvote case"
                disabled={!viewer || actionBusy}
                onClick={() => handleVote(-1)}
              >
                <ArrowBigDown className="size-4" aria-hidden="true" />
              </Button>
            </div>

            {canDismiss ? (
              <Dialog open={dismissOpen} onOpenChange={setDismissOpen}>
                <DialogTrigger asChild>
                  <Button variant="outline" size="sm">
                    <XCircle className="size-3.5" aria-hidden="true" />
                    <span>Dismiss</span>
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Dismiss case to the Kill Log?</DialogTitle>
                    <DialogDescription>
                      Dismissed cases stay publicly indexed in the Kill Log so future builders and
                      agents can learn from the falsification result.
                    </DialogDescription>
                  </DialogHeader>
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setDismissOpen(false)}>
                      Cancel
                    </Button>
                    <Button variant="destructive" disabled={actionBusy} onClick={handleDismiss}>
                      {actionBusy ? 'Dismissing...' : 'Confirm Dismiss'}
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
            ) : null}

            {canReopen ? (
              <Button variant="secondary" size="sm" disabled={actionBusy} onClick={handleReopen}>
                <RotateCcw className="size-3.5" aria-hidden="true" />
                <span>Reopen</span>
              </Button>
            ) : null}
          </div>
        </div>

        {!viewer ? (
          <p className="text-xs text-ink-muted">
            <Link
              to="/sign-in"
              search={{ redirect: `/cases/${dossier.slug}` }}
              className="text-accent-ink underline underline-offset-4"
            >
              Sign in
            </Link>{' '}
            to vote, attach exhibits, run AI evaluations, raise challenges, or comment.
          </p>
        ) : null}
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-accent/35 bg-accent/10 px-3 py-2 text-sm text-accent-ink"
        >
          {error}
        </p>
      ) : null}

      <ScoreBreakdown
        evidence={dossier.scoreEvidence}
        market={dossier.scoreMarket}
        moat={dossier.scoreMoat}
        risk={dossier.scoreRisk}
        composite={dossier.scoreComposite}
      />

      <section
        aria-labelledby="brief-heading"
        className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5"
      >
        <h2 id="brief-heading" className="text-xl font-semibold tracking-tight text-ink">
          Case Brief
        </h2>
        <TiptapJsonViewer bodyJson={dossier.bodyJson} fallbackText={dossier.bodyText} />
      </section>

      <ExhibitList
        exhibits={dossier.exhibits as ExhibitItem[]}
        canVerify={Boolean(isModOrAdmin)}
        onVerify={isModOrAdmin ? handleVerifyExhibit : undefined}
        onAddExhibit={viewer ? handleAddExhibit : undefined}
      />

      <AiPanelSection
        caseId={dossier.id}
        evaluations={dossier.evaluations as EvaluationItem[]}
        canRunAi={Boolean(viewer)}
        onTriggerEvaluation={handleTriggerEvaluation}
      />

      <ChallengeList
        challenges={dossier.challenges as ChallengeItem[]}
        exhibits={dossier.exhibits as ExhibitItem[]}
        viewerId={viewer?.id ?? null}
        viewerRole={viewer?.role ?? null}
        onResolve={viewer ? handleResolveChallenge : undefined}
        onConfirmFatal={isModOrAdmin ? handleConfirmFatal : undefined}
        onAddChallenge={viewer ? handleAddChallenge : undefined}
      />

      <PrecedentList
        precedents={dossier.precedents as PrecedentItem[]}
        onAddPrecedent={viewer ? handleAddPrecedent : undefined}
      />

      <CommentThread
        comments={dossier.comments as CommentItem[]}
        canComment={Boolean(viewer)}
        onAddComment={handleAddComment}
      />
    </article>
  );
}

export const Route = createFileRoute('/cases/$slug')({
  loader: ({ params }) => loadCaseBySlug({ data: { slug: params.slug } }),
  head: ({ loaderData }) => ({
    meta: [
      {
        title: loaderData?.dossier
          ? `${loaderData.dossier.title} — Docket`
          : 'Case not found — Docket',
      },
      {
        name: 'description',
        content: loaderData?.dossier?.oneLiner ?? 'Docket case dossier.',
      },
    ],
  }),
  component: CaseDossierPage,
});
