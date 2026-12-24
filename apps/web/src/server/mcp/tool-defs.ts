import {
  CaseInputSchema,
  type ChallengeBasis,
  ChallengeInputSchema,
  type ChallengeSeverity,
  type ChallengeStatus,
  type EvaluationVerdict,
  type EvidenceLedgerEntry,
  ExhibitInputSchema,
  type KillCriterion,
  type LifecycleState,
  type PanelRole,
  PrecedentInputSchema,
  type PrecedentOutcome,
  type QualityTier,
  type SignalType,
  type VerificationStatus,
  formatMcpCasePayload,
  spotlightUntrusted,
} from '@judexlabs/docket-protocol';
import { z } from 'zod';

const ListSortSchema = z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']);

const SearchCasesInputSchema = z.object({
  query: z.string().max(200).optional(),
  sort: ListSortSchema.optional(),
  category: z.string().min(1).max(64).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

const SearchKillLogInputSchema = z.object({
  query: z.string().max(200).optional(),
  category: z.string().min(1).max(64).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

const GetCaseInputSchema = z.object({
  slug: z.string().min(1).max(200),
});

const AddExhibitMcpInputSchema = ExhibitInputSchema.extend({
  slug: z.string().min(1).max(200),
});

const AddChallengeMcpInputSchema = ChallengeInputSchema.extend({
  slug: z.string().min(1).max(200),
});

const AddPrecedentMcpInputSchema = PrecedentInputSchema.extend({
  slug: z.string().min(1).max(200),
});

export const READ_TOOL_NAMES = new Set([
  'docket_search_cases',
  'docket_search_kill_log',
  'docket_get_case',
]);

export const WRITE_TOOL_NAMES = new Set([
  'docket_file_case',
  'docket_add_exhibit',
  'docket_add_challenge',
  'docket_add_precedent',
]);

export const MCP_TOOL_LIST = [
  {
    name: 'docket_search_cases',
    description:
      'Search public Docket cases by keyword, category, and sort order. All external text is wrapped in random Spotlighting delimiters.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 200 },
        sort: {
          type: 'string',
          enum: ['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest'],
        },
        category: { type: 'string', minLength: 1, maxLength: 64 },
        cursor: { type: 'string', maxLength: 300 },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'docket_search_kill_log',
    description:
      'Search dismissed cases in the Docket Kill Log with spotlighted exhibits, challenges, evaluations, and precedents.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 200 },
        category: { type: 'string', minLength: 1, maxLength: 64 },
        cursor: { type: 'string', maxLength: 300 },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'docket_get_case',
    description:
      'Retrieve a full Docket case dossier by slug with spotlighted exhibits, challenges, evaluations, precedents, and comments.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_file_case',
    description:
      'File a new public Docket case. Requires an API key with mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 3, maxLength: 160 },
        oneLiner: { type: 'string', minLength: 10, maxLength: 280 },
        targetPersona: { type: 'string', minLength: 2, maxLength: 160 },
        category: { type: 'string', minLength: 1, maxLength: 64 },
        bodyJson: { type: 'object' },
      },
      required: ['title', 'oneLiner', 'targetPersona', 'category'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_add_exhibit',
    description:
      'Attach an evidence exhibit with a public source URL and concise excerpt to a Docket case. Requires mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        signalType: {
          type: 'string',
          enum: [
            'USER_COMPLAINT',
            'COMPETITOR_PRICING',
            'SEARCH_TREND',
            'OPEN_ISSUE',
            'FIELD_DATA',
            'OTHER',
          ],
        },
        sourceUrl: { type: 'string', format: 'uri', maxLength: 2048 },
        excerptText: { type: 'string', minLength: 1, maxLength: 4000 },
      },
      required: ['slug', 'signalType', 'sourceUrl', 'excerptText'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_add_challenge',
    description:
      'File a structured challenge against a Docket case. EVIDENCE challenges must link at least one exhibit ID. Requires mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        basis: { type: 'string', enum: ['EVIDENCE', 'HYPOTHESIS'] },
        riskCode: { type: 'string', minLength: 1, maxLength: 80 },
        severity: { type: 'string', enum: ['CRITICAL', 'HIGH', 'MEDIUM'] },
        rationale: { type: 'string', minLength: 10, maxLength: 2000 },
        linkedExhibitIds: { type: 'array', items: { type: 'string', minLength: 1 } },
      },
      required: ['slug', 'basis', 'riskCode', 'severity', 'rationale'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_add_precedent',
    description:
      'Record a real-world precedent linked to a Docket case. Requires mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        name: { type: 'string', minLength: 1, maxLength: 120 },
        repoUrl: { type: 'string', format: 'uri', maxLength: 2048 },
        liveUrl: { type: 'string', format: 'uri', maxLength: 2048 },
        outcome: {
          type: 'string',
          enum: ['SHIPPED_ACTIVE', 'SHIPPED_PIVOTED', 'SHUTDOWN_CONFIRMED_KILL', 'IN_PROGRESS'],
        },
        summary: { type: 'string', minLength: 10, maxLength: 2000 },
      },
      required: ['slug', 'name', 'outcome', 'summary'],
      additionalProperties: false,
    },
  },
] as const;

export function parseToolInput(toolName: string, rawArgs: unknown) {
  const input = rawArgs === undefined ? {} : rawArgs;

  switch (toolName) {
    case 'docket_search_cases':
      return { name: 'docket_search_cases' as const, data: SearchCasesInputSchema.parse(input) };
    case 'docket_search_kill_log':
      return {
        name: 'docket_search_kill_log' as const,
        data: SearchKillLogInputSchema.parse(input),
      };
    case 'docket_get_case':
      return { name: 'docket_get_case' as const, data: GetCaseInputSchema.parse(input) };
    case 'docket_file_case':
      return { name: 'docket_file_case' as const, data: CaseInputSchema.parse(input) };
    case 'docket_add_exhibit':
      return { name: 'docket_add_exhibit' as const, data: AddExhibitMcpInputSchema.parse(input) };
    case 'docket_add_challenge':
      return {
        name: 'docket_add_challenge' as const,
        data: AddChallengeMcpInputSchema.parse(input),
      };
    case 'docket_add_precedent':
      return {
        name: 'docket_add_precedent' as const,
        data: AddPrecedentMcpInputSchema.parse(input),
      };
    default:
      return null;
  }
}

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
