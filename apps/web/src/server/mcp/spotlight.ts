import {
  type CaseExport,
  type ChallengeBasis,
  type ChallengeSeverity,
  type ChallengeStatus,
  type EvaluationVerdict,
  type EvidenceLedgerEntry,
  type KillCriterion,
  type LifecycleState,
  type PanelRole,
  type PrecedentOutcome,
  type QualityTier,
  type SignalType,
  type VerificationStatus,
  formatMcpCasePayload,
  spotlightUntrusted,
} from '@judexlabs/docket-protocol';

function safeParseJsonArray<T>(raw: string) {
  try {
    const parsed = JSON.parse(raw) as unknown;

    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function extractNonce(delimiter: string) {
  const match = /^<<<DOCKET_UNTRUSTED_([0-9a-f]{16})>>>$/.exec(delimiter);

  return match?.[1];
}

interface CaseSummaryRow {
  id: string;
  slug: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  lifecycleState: string;
  qualityTier: string;
  scoreComposite: number;
  scoreEvidence: number;
  scoreMarket: number;
  scoreMoat: number;
  scoreRisk: number;
  heatScore: number;
  exhibitCount: number;
  verifiedExhibitCount: number;
  challengeCount: number;
  commentCount: number;
  precedentCount: number;
  voteScore: number;
  createdAt: number;
  updatedAt: number;
}

export function spotlightCaseListItem(row: CaseSummaryRow) {
  const wrapped = formatMcpCasePayload({
    id: row.id,
    slug: row.slug,
    title: row.title,
    oneLiner: row.oneLiner,
    targetPersona: row.targetPersona,
    category: row.category,
    lifecycleState: row.lifecycleState as LifecycleState,
    qualityTier: row.qualityTier as QualityTier,
    exhibits: [],
    challenges: [],
    evaluations: [],
    precedents: [],
  });

  return {
    ...wrapped,
    scores: {
      composite: row.scoreComposite,
      evidenceStrength: row.scoreEvidence,
      marketSignal: row.scoreMarket,
      executionMoat: row.scoreMoat,
      survivalRisk: row.scoreRisk,
      heatScore: row.heatScore,
    },
    counts: {
      exhibits: row.exhibitCount,
      verifiedExhibits: row.verifiedExhibitCount,
      challenges: row.challengeCount,
      comments: row.commentCount,
      precedents: row.precedentCount,
      voteScore: row.voteScore,
    },
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

interface FullCaseRow extends CaseSummaryRow {
  bodyText?: string;
  exhibits: ReadonlyArray<{
    id: string;
    signalType: string;
    sourceUrl: string;
    excerptText: string;
    snapshotSha256: string | null;
    httpStatus: number | null;
    verificationStatus: string;
    authorHandle?: string;
    authorName?: string;
  }>;
  challenges: ReadonlyArray<{
    id: string;
    basis: string;
    riskCode: string;
    severity: string;
    rationale: string;
    linkedExhibitIdsJson: string;
    status: string;
    authorHandle?: string;
    authorName?: string;
  }>;
  evaluations: ReadonlyArray<{
    id: string;
    panelRole: string;
    verdict: string;
    summary: string;
    killCriteriaJson: string;
    evidenceLedgerJson: string;
  }>;
  precedents: ReadonlyArray<{
    id: string;
    name: string;
    repoUrl: string | null;
    liveUrl: string | null;
    outcome: string;
    summary: string;
    authorHandle?: string;
    authorName?: string;
  }>;
  comments: ReadonlyArray<{
    id: string;
    parentId: string | null;
    bodyText: string;
    createdAt: number;
    authorHandle?: string;
    authorName?: string;
  }>;
}

export function spotlightFullCase(row: FullCaseRow) {
  const wrapped = formatMcpCasePayload({
    id: row.id,
    slug: row.slug,
    title: row.title,
    oneLiner: row.oneLiner,
    targetPersona: row.targetPersona,
    category: row.category,
    lifecycleState: row.lifecycleState as LifecycleState,
    qualityTier: row.qualityTier as QualityTier,
    bodyText: row.bodyText,
    exhibits: row.exhibits.map((exhibit) => ({
      id: exhibit.id,
      signalType: exhibit.signalType as SignalType,
      sourceUrl: exhibit.sourceUrl,
      excerptText: exhibit.excerptText,
      snapshotSha256: exhibit.snapshotSha256,
      verificationStatus: exhibit.verificationStatus as VerificationStatus,
      httpStatus: exhibit.httpStatus,
    })),
    challenges: row.challenges.map((challenge) => ({
      id: challenge.id,
      basis: challenge.basis as ChallengeBasis,
      riskCode: challenge.riskCode,
      severity: challenge.severity as ChallengeSeverity,
      rationale: challenge.rationale,
      linkedExhibitIds: safeParseJsonArray<string>(challenge.linkedExhibitIdsJson),
      status: challenge.status as ChallengeStatus,
    })),
    evaluations: row.evaluations.map((evaluation) => ({
      id: evaluation.id,
      panelRole: evaluation.panelRole as PanelRole,
      verdict: evaluation.verdict as EvaluationVerdict,
      summary: evaluation.summary,
      killCriteria: safeParseJsonArray<KillCriterion>(evaluation.killCriteriaJson),
      evidenceLedger: safeParseJsonArray<EvidenceLedgerEntry>(evaluation.evidenceLedgerJson),
    })),
    precedents: row.precedents.map((precedent) => ({
      id: precedent.id,
      name: precedent.name,
      repoUrl: precedent.repoUrl ?? undefined,
      liveUrl: precedent.liveUrl ?? undefined,
      outcome: precedent.outcome as PrecedentOutcome,
      summary: precedent.summary,
    })),
  });

  const nonce = extractNonce(wrapped.delimiter);

  const wrapOptionalAuthor = (item: { authorHandle?: string; authorName?: string }) => ({
    ...(item.authorHandle !== undefined
      ? {
          authorHandle: spotlightUntrusted(item.authorHandle, nonce ? { nonce } : undefined)
            .wrapped,
        }
      : {}),
    ...(item.authorName !== undefined
      ? {
          authorName: spotlightUntrusted(item.authorName, nonce ? { nonce } : undefined).wrapped,
        }
      : {}),
  });

  return {
    ...wrapped,
    exhibits: wrapped.exhibits.map((exhibit, index) => ({
      ...exhibit,
      ...wrapOptionalAuthor(row.exhibits[index] ?? {}),
    })),
    challenges: wrapped.challenges.map((challenge, index) => ({
      ...challenge,
      ...wrapOptionalAuthor(row.challenges[index] ?? {}),
    })),
    precedents: wrapped.precedents.map((precedent, index) => ({
      ...precedent,
      ...wrapOptionalAuthor(row.precedents[index] ?? {}),
    })),
    scores: {
      composite: row.scoreComposite,
      evidenceStrength: row.scoreEvidence,
      marketSignal: row.scoreMarket,
      executionMoat: row.scoreMoat,
      survivalRisk: row.scoreRisk,
      heatScore: row.heatScore,
    },
    counts: {
      exhibits: row.exhibitCount,
      verifiedExhibits: row.verifiedExhibitCount,
      challenges: row.challengeCount,
      comments: row.commentCount,
      precedents: row.precedentCount,
      voteScore: row.voteScore,
    },
    comments: row.comments.map((comment) => ({
      id: comment.id,
      parentId: comment.parentId,
      bodyText: spotlightUntrusted(comment.bodyText, nonce ? { nonce } : undefined).wrapped,
      createdAt: comment.createdAt,
      ...wrapOptionalAuthor(comment),
    })),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function spotlightFindSimilar(
  rows: ReadonlyArray<{
    id: string;
    slug: string;
    title: string;
    oneLiner: string;
    lifecycleState: string;
    qualityTier: string;
    scoreComposite: number;
    dismissReason: string | null;
  }>,
) {
  const envelope = spotlightUntrusted('');

  const nonce = extractNonce(envelope.delimiter);

  const wrap = (value: string) => spotlightUntrusted(value, nonce ? { nonce } : undefined).wrapped;

  return {
    content_trust: envelope.contentTrust,
    delimiter: envelope.delimiter,
    notice: envelope.notice,
    items: rows.map((row) => ({
      id: row.id,
      slug: wrap(row.slug),
      title: wrap(row.title),
      oneLiner: wrap(row.oneLiner),
      lifecycleState: row.lifecycleState,
      qualityTier: row.qualityTier,
      scoreComposite: row.scoreComposite,
      dismissReason: row.dismissReason !== null ? wrap(row.dismissReason) : null,
    })),
  };
}

export function spotlightCaseExport(exported: CaseExport) {
  const envelope = spotlightUntrusted('');

  const nonce = extractNonce(envelope.delimiter);

  const wrap = (value: string) => spotlightUntrusted(value, nonce ? { nonce } : undefined).wrapped;

  return {
    content_trust: envelope.contentTrust,
    delimiter: envelope.delimiter,
    notice: envelope.notice,
    format: 'json' as const,
    export: {
      ...exported,
      slug: wrap(exported.slug),
      title: wrap(exported.title),
      oneLiner: wrap(exported.oneLiner),
      targetPersona: wrap(exported.targetPersona),
      category: wrap(exported.category),
      ...(exported.dismissReason !== undefined
        ? {
            dismissReason: exported.dismissReason !== null ? wrap(exported.dismissReason) : null,
          }
        : {}),
      exhibits: exported.exhibits.map((exhibit) => ({
        ...exhibit,
        sourceUrl: wrap(exhibit.sourceUrl),
        excerptText: wrap(exhibit.excerptText),
      })),
      challenges: exported.challenges.map((challenge) => ({
        ...challenge,
        riskCode: wrap(challenge.riskCode),
        rationale: wrap(challenge.rationale),
      })),
      evaluations: exported.evaluations.map((evaluation) => ({
        ...evaluation,
        summary: wrap(evaluation.summary),
        killCriteria: evaluation.killCriteria.map((criterion) => ({
          ...criterion,
          code: wrap(criterion.code),
          statement: wrap(criterion.statement),
        })),
        evidenceLedger: evaluation.evidenceLedger.map((entry) => ({
          ...entry,
          claim: wrap(entry.claim),
        })),
      })),
      precedents: exported.precedents.map((precedent) => ({
        ...precedent,
        name: wrap(precedent.name),
        ...(precedent.repoUrl !== undefined ? { repoUrl: wrap(precedent.repoUrl) } : {}),
        ...(precedent.liveUrl !== undefined ? { liveUrl: wrap(precedent.liveUrl) } : {}),
        summary: wrap(precedent.summary),
      })),
    },
  };
}
