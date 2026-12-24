import type {
  ChallengeBasis,
  ChallengeSeverity,
  ChallengeStatus,
  EvaluationVerdict,
  LifecycleState,
  PanelRole,
  PrecedentOutcome,
  QualityTier,
  SignalType,
  VerificationStatus,
} from '@judexlabs/docket-protocol';

type SeedUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  handle: string;
  reputationScore: number;
  role: 'user' | 'mod' | 'admin';
  banned: boolean;
  createdAt: number;
  updatedAt: number;
};

type SeedCase = {
  id: string;
  slug: string;
  authorId: string;
  title: string;
  oneLiner: string;
  targetPersona: string;
  category: string;
  bodyJson: string;
  bodyText: string;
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
  dismissReason: string | null;
  hiddenAt: number | null;
  hiddenReason: string | null;
  deletedAt: number | null;
  editedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

type ExcerptMatchStatus = 'PENDING' | 'EXACT' | 'PARTIAL' | 'MISMATCH' | 'UNCHECKED';

type PrecedentVerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED';

type SeedExhibit = {
  id: string;
  caseId: string;
  authorId: string;
  signalType: SignalType;
  sourceUrl: string;
  excerptText: string;
  snapshotSha256: string;
  r2SnapshotKey: string | null;
  httpStatus: number | null;
  verificationStatus: VerificationStatus;
  excerptMatchStatus: ExcerptMatchStatus;
  excerptMatchScore: number | null;
  fetchedPreview: string | null;
  verificationNote: string | null;
  capturedAt: number;
  verifiedAt: number | null;
  createdAt: number;
};

type SeedChallenge = {
  id: string;
  caseId: string;
  authorId: string;
  basis: ChallengeBasis;
  riskCode: string;
  severity: ChallengeSeverity;
  rationale: string;
  linkedExhibitIdsJson: string;
  status: ChallengeStatus;
  createdAt: number;
};

type SeedEvaluation = {
  id: string;
  caseId: string;
  panelRole: PanelRole;
  modelId: string;
  verdict: EvaluationVerdict;
  scoresJson: string;
  killCriteriaJson: string;
  evidenceLedgerJson: string;
  summary: string;
  openuiSpec: string;
  panelRunId: string | null;
  createdAt: number;
};

type SeedComment = {
  id: string;
  caseId: string;
  parentId: string | null;
  authorId: string;
  bodyJson: string;
  bodyText: string;
  hiddenAt: number | null;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
};

type SeedPrecedent = {
  id: string;
  caseId: string;
  authorId: string;
  name: string;
  repoUrl: string | null;
  liveUrl: string | null;
  outcome: PrecedentOutcome;
  summary: string;
  verificationStatus: PrecedentVerificationStatus;
  verifiedBy: string | null;
  verifiedAt: number | null;
  createdAt: number;
};

type SeedVote = {
  caseId: string;
  userId: string;
  value: 1 | -1;
  createdAt: number;
};

type SeedReputationEvent = {
  id: string;
  userId: string;
  delta: number;
  reason: string;
  refId: string | null;
  createdAt: number;
};

export type SeedData = {
  users: SeedUser[];
  cases: SeedCase[];
  exhibits: SeedExhibit[];
  challenges: SeedChallenge[];
  evaluations: SeedEvaluation[];
  comments: SeedComment[];
  precedents: SeedPrecedent[];
  caseVotes: SeedVote[];
  reputationEvents: SeedReputationEvent[];
};
