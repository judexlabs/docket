import {
  ChallengeInputSchema,
  ExhibitInputSchema,
  PrecedentInputSchema,
} from '@judexlabs/docket-protocol';
import { z } from 'zod';

export const SearchCasesSchema = z.object({
  query: z.string().max(200).optional(),
  sort: z.enum(['hot', 'top', 'challenged', 'kill_log', 'precedents', 'newest']).optional(),
  category: z.string().min(1).max(64).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const SearchKillLogSchema = z.object({
  query: z.string().max(200).optional(),
  category: z.string().min(1).max(64).optional(),
  cursor: z.string().max(300).optional(),
  limit: z.number().int().min(1).max(20).optional(),
});

export const SlugOnlySchema = z.object({
  slug: z.string().min(1).max(200),
});

export const AddExhibitSchema = ExhibitInputSchema.extend({ slug: z.string().min(1).max(200) });

export const AddChallengeSchema = ChallengeInputSchema.extend({ slug: z.string().min(1).max(200) });

export const AddPrecedentSchema = PrecedentInputSchema.extend({ slug: z.string().min(1).max(200) });
