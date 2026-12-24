import {
  QualityTierSchema,
  computeCaseScores,
  sanitizeTiptapDoc,
  type EvaluationVerdict,
  type EvidenceLedgerEntry,
  type KillCriterion,
  type LifecycleState,
  type PanelRole,
  type ScoreDimensions,
} from '@judexlabs/docket-protocol';
import type { SeedData } from './seed-types.ts';

export const DAY_MS = 86_400_000;

export const BASE_MS = Date.UTC(2026, 2, 10, 12, 0, 0);

function tiptapParagraphs(paragraphs: string[]) {
  return sanitizeTiptapDoc({
    type: 'doc',
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  });
}

function makeOpenUiSpec(
  verdict: EvaluationVerdict,
  summary: string,
  scores: ScoreDimensions,
  killCriteria: KillCriterion[],
  evidenceLedger: EvidenceLedgerEntry[],
) {
  return JSON.stringify({
    version: '1.0.0',
    blocks: [
      { type: 'VerdictBanner', verdict, summary },
      { type: 'ScoreBreakdown', scores },
      { type: 'KillCriteriaList', items: killCriteria },
      { type: 'EvidenceLedgerTable', entries: evidenceLedger },
    ],
  });
}

export function makeCase(input: {
  id: string;
  slug: string;
  authorId: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  paragraphs: string[];
  lifecycleState: LifecycleState;
  voteScore: number;
  dismissReason?: string | null;
  editedAt?: number | null;
  createdAt: number;
  updatedAt: number;
  exhibits: SeedData['exhibits'];
  challenges: SeedData['challenges'];
  evaluations: SeedData['evaluations'];
  comments: SeedData['comments'];
  precedents: SeedData['precedents'];
}) {
  const doc = tiptapParagraphs(input.paragraphs);

  const scores = computeCaseScores({
    exhibits: input.exhibits,
    challenges: input.challenges,
    evaluations: input.evaluations.map((evaluation) => ({
      panelRole: evaluation.panelRole,
      scores: JSON.parse(evaluation.scoresJson) as ScoreDimensions,
    })),
    precedents: input.precedents,
    voteScore: input.voteScore,
    createdAtSec: Math.floor(input.createdAt / 1000),
  });

  return {
    id: input.id,
    slug: input.slug,
    authorId: input.authorId,
    title: input.title,
    oneLiner: input.oneLiner,
    targetPersona: input.targetPersona,
    category: input.category,
    bodyJson: JSON.stringify(doc.json),
    bodyText: doc.plainText,
    lifecycleState: input.lifecycleState,
    qualityTier: QualityTierSchema.parse(scores.qualityTier),
    scoreComposite: scores.composite,
    scoreEvidence: scores.evidenceStrength,
    scoreMarket: scores.marketSignal,
    scoreMoat: scores.executionMoat,
    scoreRisk: scores.survivalRisk,
    heatScore: scores.heatScore,
    exhibitCount: input.exhibits.length,
    verifiedExhibitCount: scores.verifiedExhibitCount,
    challengeCount: input.challenges.length,
    commentCount: input.comments.length,
    precedentCount: input.precedents.length,
    voteScore: input.voteScore,
    dismissReason: input.dismissReason ?? null,
    hiddenAt: null,
    hiddenReason: null,
    deletedAt: null,
    editedAt: input.editedAt ?? null,
    createdAt: input.createdAt,
    updatedAt: input.updatedAt,
  } satisfies SeedData['cases'][number];
}

export function makeEval(input: {
  id: string;
  caseId: string;
  panelRole: PanelRole;
  verdict: EvaluationVerdict;
  summary: string;
  scores: ScoreDimensions;
  killCriteria: KillCriterion[];
  evidenceLedger: EvidenceLedgerEntry[];
  createdAt: number;
}) {
  return {
    id: input.id,
    caseId: input.caseId,
    panelRole: input.panelRole,
    modelId: 'docket-heuristic-v1',
    verdict: input.verdict,
    scoresJson: JSON.stringify(input.scores),
    killCriteriaJson: JSON.stringify(input.killCriteria),
    evidenceLedgerJson: JSON.stringify(input.evidenceLedger),
    summary: input.summary,
    openuiSpec: makeOpenUiSpec(
      input.verdict,
      input.summary,
      input.scores,
      input.killCriteria,
      input.evidenceLedger,
    ),
    panelRunId: null,
    createdAt: input.createdAt,
  } satisfies SeedData['evaluations'][number];
}

export function makeComment(
  id: string,
  caseId: string,
  authorId: string,
  text: string,
  createdAt: number,
  parentId: string | null = null,
) {
  const doc = tiptapParagraphs([text]);

  return {
    id,
    caseId,
    parentId,
    authorId,
    bodyJson: JSON.stringify(doc.json),
    bodyText: doc.plainText,
    hiddenAt: null,
    deletedAt: null,
    createdAt,
    updatedAt: createdAt,
  } satisfies SeedData['comments'][number];
}

export function sha(fill: string) {
  return fill.repeat(64).slice(0, 64);
}
