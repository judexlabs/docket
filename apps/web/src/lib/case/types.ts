import type {
  ChallengeBasis,
  ChallengeSeverity,
  ChallengeStatus,
  ExcerptMatchStatus,
  LifecycleState,
  PrecedentOutcome,
  PrecedentVerificationStatus,
  QualityTier,
  SignalType,
  VerificationStatus,
} from '@judexlabs/docket-protocol';

export interface CaseSummaryItem {
  id: string;
  slug: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  lifecycleState: LifecycleState;
  qualityTier: QualityTier;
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
  dismissReason?: string | null;
  editedAt?: number | null;
  createdAt: number;
  authorHandle: string;
}

export interface ExhibitItem {
  id: string;
  signalType: SignalType;
  sourceUrl: string;
  excerptText: string;
  snapshotSha256: string;
  httpStatus: number | null;
  verificationStatus: VerificationStatus;
  excerptMatchStatus?: ExcerptMatchStatus;
  excerptMatchScore?: number | null;
  fetchedPreview?: string | null;
  verificationNote?: string | null;
  authorHandle?: string;
  authorName?: string;
  capturedAt: number;
  verifiedAt: number | null;
}

export interface ChallengeItem {
  id: string;
  authorId: string;
  authorHandle?: string;
  authorName?: string;
  basis: ChallengeBasis;
  riskCode: string;
  severity: ChallengeSeverity;
  rationale: string;
  linkedExhibitIdsJson: string;
  status: ChallengeStatus;
  createdAt: number;
}

export interface EvaluationItem {
  id: string;
  panelRole: string;
  modelId: string;
  verdict: string;
  summary: string;
  openuiSpec: string;
  createdAt: number;
}

export interface CommentItem {
  id: string;
  parentId: string | null;
  authorId: string;
  authorHandle?: string;
  authorName?: string;
  bodyJson: string;
  bodyText: string;
  createdAt: number;
}

export interface PrecedentItem {
  id: string;
  authorId?: string;
  authorHandle?: string;
  authorName?: string;
  name: string;
  repoUrl: string | null;
  liveUrl: string | null;
  outcome: PrecedentOutcome;
  summary: string;
  verificationStatus?: PrecedentVerificationStatus;
  verifiedAt?: number | null;
  createdAt: number;
}
