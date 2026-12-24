import {
  ChallengeInputSchema,
  ExhibitInputSchema,
  PanelRoleSchema,
  PrecedentInputSchema,
} from '@judexlabs/docket-protocol';
import { z } from 'zod';

const SlugSchema = z.string().min(1).max(200);

export const TOOL_SCHEMAS = {
  searchCases: z.object({
    query: z.string().max(200).optional(),
    sort: z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']).optional(),
    category: z.string().min(1).max(64).optional(),
    cursor: z.string().max(300).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  searchKillLog: z.object({
    query: z.string().max(200).optional(),
    category: z.string().min(1).max(64).optional(),
    cursor: z.string().max(300).optional(),
    limit: z.number().int().min(1).max(20).optional(),
  }),
  slugOnly: z.object({
    slug: SlugSchema,
  }),
  findSimilar: z.object({
    title: z.string().min(1).max(200),
    oneLiner: z.string().max(400).optional(),
    limit: z.number().int().min(1).max(5).optional(),
  }),
  exportCase: z.object({
    slug: SlugSchema,
    format: z.enum(['json', 'markdown']).default('json'),
  }),
  addExhibit: ExhibitInputSchema.extend({ slug: SlugSchema }),
  addChallenge: ChallengeInputSchema.extend({ slug: SlugSchema }),
  addPrecedent: PrecedentInputSchema.extend({ slug: SlugSchema }),
  triggerEvaluation: z.object({
    slug: SlugSchema,
    panelRole: PanelRoleSchema.default('INTAKE_TRIAGE'),
    mode: z.enum(['single', 'panel']).default('single'),
  }),
  addComment: z.object({
    slug: SlugSchema,
    body: z.string().trim().min(1).max(4000),
    parentId: z.string().min(1).optional(),
  }),
  dismissCase: z.object({
    slug: SlugSchema,
    reason: z.string().max(500).optional(),
  }),
  resolveChallenge: z.object({
    challengeId: z.string().min(1),
  }),
} as const;

export const PROMPT_SCHEMAS = {
  preBuild: z.object({
    title: z.string().trim().min(1).max(200),
    oneLiner: z.string().trim().max(400).optional(),
    targetPersona: z.string().trim().max(160).optional(),
  }),
  redTeam: z.object({
    slug: z.string().trim().min(1).max(200),
    focus: z.string().trim().max(120).optional(),
  }),
} as const;
