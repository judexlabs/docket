import {
  CaseInputSchema,
  ChallengeInputSchema,
  ExhibitInputSchema,
  PanelRoleSchema,
  PrecedentInputSchema,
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

const FindSimilarInputSchema = z.object({
  title: z.string().min(1).max(200),
  oneLiner: z.string().max(400).optional(),
  limit: z.number().int().min(1).max(5).optional(),
});

const ExportCaseInputSchema = z.object({
  slug: z.string().min(1).max(200),
  format: z.enum(['json', 'markdown']).default('json'),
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

const TriggerEvaluationInputSchema = z.object({
  slug: z.string().min(1).max(200),
  panelRole: PanelRoleSchema.default('INTAKE_TRIAGE'),
  mode: z.enum(['single', 'panel']).default('single'),
});

const AddCommentInputSchema = z.object({
  slug: z.string().min(1).max(200),
  body: z.string().trim().min(1).max(4000),
  parentId: z.string().min(1).optional(),
});

const DismissCaseInputSchema = z.object({
  slug: z.string().min(1).max(200),
  reason: z.string().max(500).optional(),
});

const ResolveChallengeInputSchema = z.object({
  challengeId: z.string().min(1),
});

export const READ_TOOL_NAMES = new Set([
  'docket_search_cases',
  'docket_search_kill_log',
  'docket_get_case',
  'docket_find_similar',
  'docket_export_case',
]);

export const WRITE_TOOL_NAMES = new Set([
  'docket_file_case',
  'docket_add_exhibit',
  'docket_add_challenge',
  'docket_add_precedent',
  'docket_trigger_evaluation',
  'docket_add_comment',
  'docket_dismiss_case',
  'docket_resolve_challenge',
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
    name: 'docket_find_similar',
    description:
      'Check for similar existing Docket cases (prioritizing Kill Log and precedents) before filing or building.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        oneLiner: { type: 'string', maxLength: 400 },
        limit: { type: 'integer', minimum: 1, maximum: 5 },
      },
      required: ['title'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_export_case',
    description:
      'Export a canonical CC BY-SA 4.0 Docket case dossier (schemaVersion 1.1.0, excluding REJECTED precedents) as JSON or Markdown.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        format: { type: 'string', enum: ['json', 'markdown'] },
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
  {
    name: 'docket_trigger_evaluation',
    description:
      'Trigger a single-seat AI evaluation or 4-seat panel review on a Docket case. Requires mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        panelRole: {
          type: 'string',
          enum: [
            'INTAKE_TRIAGE',
            'DISTRIBUTION_RED_TEAM',
            'MONETIZATION_RED_TEAM',
            'MOAT_RED_TEAM',
          ],
        },
        mode: { type: 'string', enum: ['single', 'panel'] },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_add_comment',
    description:
      'Add a discussion comment (or reply) to a Docket case. Requires mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        body: { type: 'string', minLength: 1, maxLength: 4000 },
        parentId: { type: 'string', minLength: 1 },
      },
      required: ['slug', 'body'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_dismiss_case',
    description:
      'Dismiss a Docket case into the Kill Log with an optional reason. Requires author, mod, or admin privileges plus mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', minLength: 1, maxLength: 200 },
        reason: { type: 'string', maxLength: 500 },
      },
      required: ['slug'],
      additionalProperties: false,
    },
  },
  {
    name: 'docket_resolve_challenge',
    description:
      'Mark an open challenge as ADDRESSED. Requires challenger, mod, or admin privileges plus mcp:write and cases:write.',
    inputSchema: {
      type: 'object',
      properties: {
        challengeId: { type: 'string', minLength: 1 },
      },
      required: ['challengeId'],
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
    case 'docket_find_similar':
      return { name: 'docket_find_similar' as const, data: FindSimilarInputSchema.parse(input) };
    case 'docket_export_case':
      return { name: 'docket_export_case' as const, data: ExportCaseInputSchema.parse(input) };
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
    case 'docket_trigger_evaluation':
      return {
        name: 'docket_trigger_evaluation' as const,
        data: TriggerEvaluationInputSchema.parse(input),
      };
    case 'docket_add_comment':
      return { name: 'docket_add_comment' as const, data: AddCommentInputSchema.parse(input) };
    case 'docket_dismiss_case':
      return { name: 'docket_dismiss_case' as const, data: DismissCaseInputSchema.parse(input) };
    case 'docket_resolve_challenge':
      return {
        name: 'docket_resolve_challenge' as const,
        data: ResolveChallengeInputSchema.parse(input),
      };
    default:
      return null;
  }
}
