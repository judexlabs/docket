import { z } from 'zod';
import { validateExhibitUrl } from './url-guard.ts';

const SafeExhibitUrlSchema = z
  .url()
  .max(2048)
  .superRefine((value, ctx) => {
    const checked = validateExhibitUrl(value);

    if (!checked.ok) {
      ctx.addIssue({
        code: 'custom',
        message: checked.reason,
      });
    }
  });

export const LifecycleStateSchema = z.enum([
  'FILED',
  'EXAMINING',
  'VIABLE',
  'CHALLENGED',
  'DISMISSED',
  'PRECEDENT',
]);

export type LifecycleState = z.infer<typeof LifecycleStateSchema>;

export const QualityTierSchema = z.enum([
  'UNVERIFIED',
  'EVIDENCED',
  'STRESS_TESTED',
  'PRECEDENT_BACKED',
]);

export type QualityTier = z.infer<typeof QualityTierSchema>;

export const EvidenceLedgerTierSchema = z.enum([
  'VERIFIED_FACT',
  'COMPUTED',
  'INFERENCE',
  'UNSUPPORTED',
]);

export type EvidenceLedgerTier = z.infer<typeof EvidenceLedgerTierSchema>;

export const SignalTypeSchema = z.enum([
  'USER_COMPLAINT',
  'COMPETITOR_PRICING',
  'SEARCH_TREND',
  'OPEN_ISSUE',
  'FIELD_DATA',
  'OTHER',
]);

export type SignalType = z.infer<typeof SignalTypeSchema>;

export const ChallengeBasisSchema = z.enum(['EVIDENCE', 'HYPOTHESIS']);

export type ChallengeBasis = z.infer<typeof ChallengeBasisSchema>;

export const ChallengeSeveritySchema = z.enum(['CRITICAL', 'HIGH', 'MEDIUM']);

export type ChallengeSeverity = z.infer<typeof ChallengeSeveritySchema>;

export const ChallengeStatusSchema = z.enum(['OPEN', 'ADDRESSED', 'CONFIRMED_FATAL']);

export type ChallengeStatus = z.infer<typeof ChallengeStatusSchema>;

export const PanelRoleSchema = z.enum([
  'INTAKE_TRIAGE',
  'DISTRIBUTION_RED_TEAM',
  'MONETIZATION_RED_TEAM',
  'MOAT_RED_TEAM',
]);

export type PanelRole = z.infer<typeof PanelRoleSchema>;

export const PrecedentOutcomeSchema = z.enum([
  'SHIPPED_ACTIVE',
  'SHIPPED_PIVOTED',
  'SHUTDOWN_CONFIRMED_KILL',
  'IN_PROGRESS',
]);

export type PrecedentOutcome = z.infer<typeof PrecedentOutcomeSchema>;

export const ApiKeyScopeSchema = z.enum(['cases:read', 'cases:write', 'mcp:read', 'mcp:write']);

export type ApiKeyScope = z.infer<typeof ApiKeyScopeSchema>;

export const VerificationStatusSchema = z.enum(['PENDING', 'VERIFIED', 'UNVERIFIED']);

export type VerificationStatus = z.infer<typeof VerificationStatusSchema>;

export const ExcerptMatchStatusSchema = z.enum([
  'PENDING',
  'EXACT',
  'PARTIAL',
  'MISMATCH',
  'UNCHECKED',
]);

export type ExcerptMatchStatus = z.infer<typeof ExcerptMatchStatusSchema>;

export const PrecedentVerificationStatusSchema = z.enum(['PENDING', 'VERIFIED', 'REJECTED']);

export type PrecedentVerificationStatus = z.infer<typeof PrecedentVerificationStatusSchema>;

export const EvaluationVerdictSchema = z.enum([
  'VIABLE',
  'CHALLENGED',
  'FATAL_KILL',
  'NEEDS_EVIDENCE',
]);

export type EvaluationVerdict = z.infer<typeof EvaluationVerdictSchema>;

export const KillCriterionSchema = z.object({
  code: z.string().min(1).max(80),
  severity: ChallengeSeveritySchema,
  statement: z.string().min(1).max(500),
  status: ChallengeStatusSchema,
});

export type KillCriterion = z.infer<typeof KillCriterionSchema>;

export const EvidenceLedgerEntrySchema = z
  .object({
    tier: EvidenceLedgerTierSchema,
    claim: z.string().min(1).max(1000),
    linkedExhibitIds: z.array(z.string().min(1)),
  })
  .refine((entry) => entry.tier !== 'INFERENCE' || entry.linkedExhibitIds.length >= 1, {
    message: 'INFERENCE entries must link at least one exhibit ID.',
    path: ['linkedExhibitIds'],
  });

export type EvidenceLedgerEntry = z.infer<typeof EvidenceLedgerEntrySchema>;

const ScoreValueSchema = z.number().finite().min(0).max(100);

export const ScoreDimensionsSchema = z.object({
  evidenceStrength: ScoreValueSchema,
  marketSignal: ScoreValueSchema,
  executionMoat: ScoreValueSchema,
  survivalRisk: ScoreValueSchema,
  composite: ScoreValueSchema,
});

export type ScoreDimensions = z.infer<typeof ScoreDimensionsSchema>;

export const CaseInputSchema = z.object({
  title: z.string().min(3).max(160),
  oneLiner: z.string().min(10).max(280),
  targetPersona: z.string().min(2).max(160),
  category: z.string().min(1).max(64),
  bodyJson: z.record(z.string(), z.unknown()).optional(),
});

export type CaseInput = z.infer<typeof CaseInputSchema>;

export const ExhibitInputSchema = z.object({
  signalType: SignalTypeSchema,
  sourceUrl: SafeExhibitUrlSchema,
  excerptText: z.string().min(1).max(4000),
});

export type ExhibitInput = z.infer<typeof ExhibitInputSchema>;

export const ChallengeInputSchema = z
  .object({
    basis: ChallengeBasisSchema,
    riskCode: z.string().min(1).max(80),
    severity: ChallengeSeveritySchema,
    rationale: z.string().min(10).max(2000),
    linkedExhibitIds: z.array(z.string().min(1)).default([]),
  })
  .refine((challenge) => challenge.basis !== 'EVIDENCE' || challenge.linkedExhibitIds.length >= 1, {
    message: 'EVIDENCE challenges must link at least one exhibit ID.',
    path: ['linkedExhibitIds'],
  });

export type ChallengeInput = z.infer<typeof ChallengeInputSchema>;

export const PrecedentInputSchema = z.object({
  name: z.string().min(1).max(120),
  repoUrl: SafeExhibitUrlSchema.optional(),
  liveUrl: SafeExhibitUrlSchema.optional(),
  outcome: PrecedentOutcomeSchema,
  summary: z.string().min(10).max(2000),
});

export type PrecedentInput = z.infer<typeof PrecedentInputSchema>;

export const EvaluationOutputSchema = z.object({
  panelRole: PanelRoleSchema,
  verdict: EvaluationVerdictSchema,
  summary: z.string().min(1).max(2000),
  scores: ScoreDimensionsSchema,
  killCriteria: z.array(KillCriterionSchema),
  evidenceLedger: z.array(EvidenceLedgerEntrySchema),
});

export type EvaluationOutput = z.infer<typeof EvaluationOutputSchema>;

const ExportedExhibitSchema = z.object({
  id: z.string().min(1),
  signalType: SignalTypeSchema,
  sourceUrl: SafeExhibitUrlSchema,
  excerptText: z.string().min(1).max(4000),
  snapshotSha256: z.string().regex(/^[0-9a-f]{64}$/),
  httpStatus: z.number().int().min(100).max(599).nullable(),
  verificationStatus: VerificationStatusSchema,
  excerptMatchStatus: ExcerptMatchStatusSchema.optional(),
  capturedAt: z.iso.datetime(),
  verifiedAt: z.iso.datetime().nullable(),
});

const ExportedChallengeSchema = z
  .object({
    id: z.string().min(1),
    basis: ChallengeBasisSchema,
    riskCode: z.string().min(1).max(80),
    severity: ChallengeSeveritySchema,
    rationale: z.string().min(10).max(2000),
    linkedExhibitIds: z.array(z.string().min(1)),
    status: ChallengeStatusSchema,
    createdAt: z.iso.datetime(),
  })
  .refine((challenge) => challenge.basis !== 'EVIDENCE' || challenge.linkedExhibitIds.length >= 1, {
    message: 'EVIDENCE challenges must link at least one exhibit ID.',
    path: ['linkedExhibitIds'],
  });

const ExportedEvaluationSchema = EvaluationOutputSchema.extend({
  id: z.string().min(1),
  createdAt: z.iso.datetime(),
});

const ExportedPrecedentSchema = PrecedentInputSchema.extend({
  id: z.string().min(1),
  verificationStatus: PrecedentVerificationStatusSchema.optional(),
  createdAt: z.iso.datetime(),
});

export const CaseExportSchema = z.object({
  schemaVersion: z.enum(['1.0.0', '1.1.0']),
  license: z.literal('CC-BY-SA-4.0'),
  attributionNote: z.string().min(1),
  id: z.string().min(1),
  slug: z.string().min(1),
  title: z.string().min(3).max(160),
  oneLiner: z.string().min(10).max(280),
  targetPersona: z.string().min(2).max(160),
  category: z.string().min(1).max(64),
  lifecycleState: LifecycleStateSchema,
  qualityTier: QualityTierSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  editedAt: z.iso.datetime().nullable().optional(),
  dismissReason: z.string().max(500).nullable().optional(),
  voteScore: z.number().int(),
  scores: ScoreDimensionsSchema.extend({
    heatScore: z.number().finite(),
  }),
  exhibits: z.array(ExportedExhibitSchema),
  challenges: z.array(ExportedChallengeSchema),
  evaluations: z.array(ExportedEvaluationSchema),
  precedents: z.array(ExportedPrecedentSchema),
});

export type CaseExport = z.infer<typeof CaseExportSchema>;
