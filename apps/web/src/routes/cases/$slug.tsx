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
import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AiPanelSection } from '@/components/cases/ai-panel-section.tsx';
import { buildByokHeaders } from '@/components/cases/byok-controls.tsx';
import { CaseDossierHeader } from '@/components/cases/case-dossier-header.tsx';
import { ChallengeList } from '@/components/cases/challenge-list.tsx';
import { CommentThread } from '@/components/cases/comment-thread.tsx';
import { ExhibitList } from '@/components/cases/exhibit-list.tsx';
import { PrecedentList } from '@/components/cases/precedent-list.tsx';
import { ScoreBreakdown } from '@/components/cases/score-breakdown.tsx';
import { useCaseAnchorActions, usePanelReview } from '@/components/cases/use-panel-review.ts';
import { TiptapJsonViewer } from '@/components/editor/tiptap-editor.tsx';
import { Button } from '@/components/ui/button.tsx';
import { extractErrorMessage } from '@/lib/ai-stream.ts';
import type {
  ChallengeItem,
  CommentItem,
  EvaluationItem,
  ExhibitItem,
  PrecedentItem,
} from '@/lib/case/types.ts';
import { createDocketRpcClient } from '@/lib/orpc-client.ts';
import type { ByokProvider } from '@/server/ai/rubrics.ts';
import { loadCaseBySlug } from '@/server/web-loaders.ts';

type DossierData = NonNullable<Awaited<ReturnType<typeof loadCaseBySlug>>['dossier']>;

const EDITABLE_STATES = new Set<string>(['FILED', 'EXAMINING', 'CHALLENGED', 'VIABLE']);

function CaseDossierPage() {
  const loaderData = Route.useLoaderData();

  const [dossier, setDossier] = useState<DossierData | null>(loaderData.dossier);

  const [dismissOpen, setDismissOpen] = useState(false);

  const [editOpen, setEditOpen] = useState(false);

  const [hideOpen, setHideOpen] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDossier(loaderData.dossier);

    setError(null);
  }, [loaderData]);

  const refreshDossier = useCallback(
    async (byokKey?: string) => {
      if (!dossier) {
        return;
      }

      const rpc = createDocketRpcClient({
        headers: byokKey ? { 'x-ai-api-key': byokKey } : undefined,
      });

      const latest = await rpc.cases.getBySlug({ slug: dossier.slug });

      setDossier(latest);
    },
    [dossier],
  );

  const { panelRuns, panelBusy, triggerPanel } = usePanelReview(
    dossier?.id ?? null,
    refreshDossier,
  );

  const { prefillChallenge, highlightedExhibitId, promoteKillCriterion, focusExhibit } =
    useCaseAnchorActions(Boolean(loaderData.viewer));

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

  const activeDossier = dossier;

  const viewer = loaderData.viewer;

  const isModOrAdmin = viewer?.role === 'mod' || viewer?.role === 'admin';

  const isAuthor = viewer !== null && viewer.id === activeDossier.authorId;

  const lifecycleState = activeDossier.lifecycleState as LifecycleState;

  const qualityTier = activeDossier.qualityTier as QualityTier;

  const canEdit = (isAuthor || isModOrAdmin) && EDITABLE_STATES.has(lifecycleState);

  const canDismiss = (isAuthor || isModOrAdmin) && EDITABLE_STATES.has(lifecycleState);

  const canReopen = isModOrAdmin && lifecycleState === 'DISMISSED';

  const canHide = isModOrAdmin && activeDossier.hiddenAt === null;

  const viewerVote: -1 | 0 | 1 =
    activeDossier.viewerVote === 1 || activeDossier.viewerVote === -1
      ? activeDossier.viewerVote
      : 0;

  async function handleVote(clicked: -1 | 1) {
    const nextValue: -1 | 0 | 1 = viewerVote === clicked ? 0 : clicked;

    setActionBusy(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.vote({ caseId: activeDossier.id, value: nextValue });

      await refreshDossier();
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to record vote.'));
    } finally {
      setActionBusy(false);
    }
  }

  async function handleUpdateCase(input: {
    title?: string;
    oneLiner?: string;
    targetPersona?: string;
    category?: string;
    bodyJson?: Record<string, unknown>;
  }) {
    const rpc = createDocketRpcClient();

    await rpc.cases.update({ caseId: activeDossier.id, ...input });

    await refreshDossier();
  }

  async function handleDismiss(reason?: string) {
    setActionBusy(true);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.dismiss({ caseId: activeDossier.id, ...(reason ? { reason } : {}) });

      setDismissOpen(false);

      try {
        await refreshDossier();
      } catch (err) {
        setError(extractErrorMessage(err, 'Case dismissed, but failed to refresh dossier.'));
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleHideCase(reason: string) {
    setActionBusy(true);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.hide({ caseId: activeDossier.id, reason });

      setHideOpen(false);

      try {
        await refreshDossier();
      } catch (err) {
        setError(extractErrorMessage(err, 'Case hidden, but failed to refresh dossier.'));
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleReopen() {
    setActionBusy(true);

    setError(null);

    try {
      const rpc = createDocketRpcClient();

      await rpc.cases.reopen({ caseId: activeDossier.id });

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

    await rpc.exhibits.add({ caseId: activeDossier.id, ...input });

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

    await rpc.challenges.add({ caseId: activeDossier.id, ...input });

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

    await rpc.precedents.add({ caseId: activeDossier.id, ...input });

    await refreshDossier();
  }

  async function handleAddComment(input: { bodyJson: Record<string, unknown>; parentId?: string }) {
    const rpc = createDocketRpcClient();

    await rpc.comments.add({ caseId: activeDossier.id, ...input });

    await refreshDossier();
  }

  async function handleHideComment(commentId: string) {
    const rpc = createDocketRpcClient();

    await rpc.comments.hide({ commentId });

    await refreshDossier();
  }

  async function handleTriggerEvaluation(
    panelRole: PanelRole,
    byokKey: string,
    byokMeta?: { provider: ByokProvider; model: string },
  ) {
    const headers = buildByokHeaders({
      apiKey: byokKey,
      provider: byokMeta?.provider ?? 'openai',
      model: byokMeta?.model,
    });

    const rpc = createDocketRpcClient({
      headers: Object.keys(headers).length > 0 ? headers : undefined,
    });

    await rpc.evaluations.trigger({ caseId: activeDossier.id, panelRole });

    await refreshDossier();
  }

  return (
    <article className="flex flex-col gap-8">
      <CaseDossierHeader
        slug={dossier.slug}
        title={dossier.title}
        oneLiner={dossier.oneLiner}
        targetPersona={dossier.targetPersona}
        category={dossier.category}
        bodyJson={dossier.bodyJson}
        bodyText={dossier.bodyText}
        authorHandle={dossier.authorHandle}
        createdAt={dossier.createdAt}
        editedAt={dossier.editedAt}
        hiddenAt={dossier.hiddenAt}
        dismissReason={dossier.dismissReason}
        lifecycleState={lifecycleState}
        qualityTier={qualityTier}
        verifiedExhibitCount={dossier.verifiedExhibitCount}
        voteScore={dossier.voteScore}
        viewerVote={viewerVote}
        signedIn={Boolean(viewer)}
        canEdit={canEdit}
        canDismiss={canDismiss}
        canHide={canHide}
        canReopen={canReopen}
        actionBusy={actionBusy}
        editOpen={editOpen}
        onEditOpenChange={setEditOpen}
        dismissOpen={dismissOpen}
        onDismissOpenChange={setDismissOpen}
        hideOpen={hideOpen}
        onHideOpenChange={setHideOpen}
        onVote={handleVote}
        onUpdateCase={handleUpdateCase}
        onDismiss={handleDismiss}
        onHideCase={handleHideCase}
        onReopen={handleReopen}
      />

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
        highlightedExhibitId={highlightedExhibitId}
        onVerify={isModOrAdmin ? handleVerifyExhibit : undefined}
        onAddExhibit={viewer ? handleAddExhibit : undefined}
      />

      <AiPanelSection
        caseId={dossier.id}
        evaluations={dossier.evaluations as EvaluationItem[]}
        panelRuns={panelRuns}
        panelBusy={panelBusy}
        caseEditedAt={dossier.editedAt}
        canRunAi={Boolean(viewer)}
        onTriggerEvaluation={handleTriggerEvaluation}
        onTriggerPanel={viewer ? triggerPanel : undefined}
        onPromoteKillCriterion={viewer ? promoteKillCriterion : undefined}
        onFocusExhibit={focusExhibit}
      />

      <ChallengeList
        challenges={dossier.challenges as ChallengeItem[]}
        exhibits={dossier.exhibits as ExhibitItem[]}
        viewerId={viewer?.id ?? null}
        viewerRole={viewer?.role ?? null}
        prefillChallenge={prefillChallenge}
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
        canModerate={Boolean(isModOrAdmin)}
        onAddComment={handleAddComment}
        onHideComment={isModOrAdmin ? handleHideComment : undefined}
      />
    </article>
  );
}

export const Route = createFileRoute('/cases/$slug')({
  loader: ({ params }) => loadCaseBySlug({ data: { slug: params.slug } }),
  head: ({ loaderData }) => {
    const dossier = loaderData?.dossier;

    const title = dossier ? `${dossier.title} — Docket` : 'Case not found — Docket';

    const description = dossier?.oneLiner ?? 'Docket case dossier.';

    const ogImage = dossier
      ? `https://docket.judexlabs.com/api/og/${encodeURIComponent(dossier.slug)}.png`
      : undefined;

    return {
      meta: [
        { title },
        { name: 'description', content: description },
        { property: 'og:title', content: title },
        { property: 'og:description', content: description },
        { property: 'og:type', content: 'article' },
        ...(ogImage ? [{ property: 'og:image', content: ogImage }] : []),
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
    };
  },
  component: CaseDossierPage,
});
