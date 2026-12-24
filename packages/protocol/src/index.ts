export { matchExhibitExcerpt } from './excerpt-match.ts';

export { formatCaseExportMarkdown } from './export-markdown.ts';

export {
  canTransitionCase,
  canTransitionChallengeStatus,
  resolveNextStateAfterChallenge,
  resolveNextStateAfterEvaluation,
  resolveNextStateAfterPrecedent,
} from './lifecycle.ts';

export { PanelSynthesisSchema, synthesizePanelRun } from './panel-synthesis.ts';

export type { PanelSynthesis } from './panel-synthesis.ts';

export { sanitizeTiptapDoc, stripInvisibleAndComments } from './sanitize.ts';

export {
  ApiKeyScopeSchema,
  CaseExportSchema,
  CaseInputSchema,
  ChallengeBasisSchema,
  ChallengeInputSchema,
  ChallengeSeveritySchema,
  ChallengeStatusSchema,
  EvaluationOutputSchema,
  EvaluationVerdictSchema,
  EvidenceLedgerEntrySchema,
  EvidenceLedgerTierSchema,
  ExcerptMatchStatusSchema,
  ExhibitInputSchema,
  KillCriterionSchema,
  LifecycleStateSchema,
  PanelRoleSchema,
  PrecedentInputSchema,
  PrecedentOutcomeSchema,
  PrecedentVerificationStatusSchema,
  QualityTierSchema,
  ScoreDimensionsSchema,
  SignalTypeSchema,
  VerificationStatusSchema,
} from './schemas.ts';

export type {
  ApiKeyScope,
  CaseExport,
  CaseInput,
  ChallengeBasis,
  ChallengeInput,
  ChallengeSeverity,
  ChallengeStatus,
  EvaluationOutput,
  EvaluationVerdict,
  EvidenceLedgerEntry,
  EvidenceLedgerTier,
  ExcerptMatchStatus,
  ExhibitInput,
  KillCriterion,
  LifecycleState,
  PanelRole,
  PrecedentInput,
  PrecedentOutcome,
  PrecedentVerificationStatus,
  QualityTier,
  ScoreDimensions,
  SignalType,
  VerificationStatus,
} from './schemas.ts';

export { EPOCH_2026, computeCaseScores, computeHeatScore, computeQualityTier } from './scoring.ts';

export { formatMcpCasePayload, spotlightUntrusted } from './spotlighting.ts';

export { isPrivateOrReservedIp, sha256Hex, validateExhibitUrl } from './url-guard.ts';
