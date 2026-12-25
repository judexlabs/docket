import {
  type ChallengeBasis,
  type ChallengeSeverity,
  type ChallengeStatus,
  type EvaluationOutput,
  EvaluationOutputSchema,
  type EvaluationVerdict,
  type PanelRole,
  type SignalType,
  type VerificationStatus,
  stripInvisibleAndComments,
} from '@judexlabs/docket-protocol';
import { type DraftCritiqueOutput, DraftCritiqueOutputSchema } from '../../lib/draft-critique.ts';

export interface HeuristicCaseInput {
  id?: string;
  title: string;
  oneLiner: string;
  targetPersona?: string;
  category?: string;
  bodyText?: string;
}

export interface HeuristicExhibitInput {
  id: string;
  signalType: SignalType;
  sourceUrl: string;
  excerptText: string;
  verificationStatus: VerificationStatus;
}

export interface HeuristicChallengeInput {
  id?: string;
  basis: ChallengeBasis;
  riskCode: string;
  severity: ChallengeSeverity;
  rationale: string;
  status: ChallengeStatus;
}

interface NextExperimentSuggestion {
  title: string;
  hypothesis: string;
  successMetric: string;
  falsificationThreshold: string;
}

const ROLE_CRITERIA: Record<
  PanelRole,
  { code: string; statement: string; experimentTitle: string; metric: string; threshold: string }
> = {
  INTAKE_TRIAGE: {
    code: 'INTAKE_PROBLEM_FREQUENCY',
    statement:
      'Confirm the stated workflow pain recurs weekly for the named persona using independent third-party exhibits.',
    experimentTitle: 'Collect 3 independent recurring-pain exhibits',
    metric: 'At least 3 verified sources citing the same workflow bottleneck within the past year.',
    threshold: 'Fewer than 2 independent sources confirm recurring pain after targeted search.',
  },
  DISTRIBUTION_RED_TEAM: {
    code: 'DISTRIBUTION_CHANNEL_PROOF',
    statement:
      'Verify a repeatable, non-paid channel where the target persona already searches for or shares this problem.',
    experimentTitle: 'Test organic channel response rate',
    metric: 'At least 5 substantive replies or workflow shares from 20 targeted outreach notes.',
    threshold: 'Zero qualified conversations after 20 targeted messages in the primary channel.',
  },
  MONETIZATION_RED_TEAM: {
    code: 'WILLINGNESS_TO_PAY_GATE',
    statement:
      'Validate that the buyer already spends time or budget solving this gap before building full automation.',
    experimentTitle: 'Run concierge pricing commitment test',
    metric: 'At least 2 target buyers agree to a paid pilot or share real workflow files.',
    threshold: 'No buyer commits budget or sample data after 10 structured discovery calls.',
  },
  MOAT_RED_TEAM: {
    code: 'COMMODITIZATION_RISK',
    statement:
      'Demonstrate why incumbents or commodity wrappers cannot absorb this feature within one quarter.',
    experimentTitle: 'Benchmark incumbent and generic-tool baseline',
    metric: 'Document a reproducible gap >= 15% on accuracy, latency, or workflow switching cost.',
    threshold: 'Existing tools cover >= 90% of the core workflow with no major friction.',
  },
};

function sanitizeShort(value: string, maxLength: number) {
  return stripInvisibleAndComments(value).replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function clampScore(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function computeMarketSignal(verifiedExhibits: ReadonlyArray<HeuristicExhibitInput>) {
  if (verifiedExhibits.length === 0) {
    return 18;
  }

  const distinctTypes = new Set(verifiedExhibits.map((exhibit) => exhibit.signalType));

  const highSignalBonus = verifiedExhibits.some(
    (exhibit) =>
      exhibit.signalType === 'USER_COMPLAINT' ||
      exhibit.signalType === 'FIELD_DATA' ||
      exhibit.signalType === 'OPEN_ISSUE',
  )
    ? 14
    : 0;

  return clampScore(26 + distinctTypes.size * 12 + highSignalBonus);
}

function computeExecutionMoat(verifiedExhibits: ReadonlyArray<HeuristicExhibitInput>) {
  const hasCompetitorOrField = verifiedExhibits.some(
    (exhibit) => exhibit.signalType === 'COMPETITOR_PRICING' || exhibit.signalType === 'FIELD_DATA',
  );

  return hasCompetitorOrField ? 48 : 36;
}

function resolveVerdict(input: {
  verifiedCount: number;
  hasConfirmedFatal: boolean;
  openCriticalCount: number;
  openHighCount: number;
}) {
  if (input.hasConfirmedFatal) {
    return 'FATAL_KILL' satisfies EvaluationVerdict;
  }

  if (input.openCriticalCount > 0) {
    return 'CHALLENGED' satisfies EvaluationVerdict;
  }

  if (input.verifiedCount === 0) {
    return 'NEEDS_EVIDENCE' satisfies EvaluationVerdict;
  }

  if (input.openHighCount > 0) {
    return 'CHALLENGED' satisfies EvaluationVerdict;
  }

  return 'VIABLE' satisfies EvaluationVerdict;
}

export function buildHeuristicEvaluation(input: {
  panelRole: PanelRole;
  caseData: HeuristicCaseInput;
  exhibits: ReadonlyArray<HeuristicExhibitInput>;
  challenges?: ReadonlyArray<HeuristicChallengeInput>;
}) {
  const title = sanitizeShort(input.caseData.title, 120) || 'Untitled case';

  const persona = sanitizeShort(input.caseData.targetPersona ?? '', 80) || 'the target persona';

  const challenges = input.challenges ?? [];

  const verifiedExhibits = input.exhibits.filter(
    (exhibit) => exhibit.verificationStatus === 'VERIFIED',
  );

  const unverifiedExhibits = input.exhibits.filter(
    (exhibit) => exhibit.verificationStatus !== 'VERIFIED',
  );

  const hasConfirmedFatal = challenges.some((challenge) => challenge.status === 'CONFIRMED_FATAL');

  const openChallenges = challenges.filter((challenge) => challenge.status === 'OPEN');

  const openCritical = openChallenges.filter((challenge) => challenge.severity === 'CRITICAL');

  const openHigh = openChallenges.filter((challenge) => challenge.severity === 'HIGH');

  const verdict = resolveVerdict({
    verifiedCount: verifiedExhibits.length,
    hasConfirmedFatal,
    openCriticalCount: openCritical.length,
    openHighCount: openHigh.length,
  });

  const evidenceStrength =
    verifiedExhibits.length === 0 ? 0 : clampScore(Math.min(82, 22 + verifiedExhibits.length * 20));

  const marketSignal = computeMarketSignal(verifiedExhibits);

  const executionMoat = computeExecutionMoat(verifiedExhibits);

  const survivalRisk = clampScore(
    (hasConfirmedFatal ? 92 : 52) +
      openCritical.length * 16 +
      openHigh.length * 10 -
      Math.min(16, verifiedExhibits.length * 6),
  );

  const composite = clampScore(
    (evidenceStrength + marketSignal + executionMoat + (100 - survivalRisk)) / 4,
  );

  const roleMeta = ROLE_CRITERIA[input.panelRole];

  const killCriteria: EvaluationOutput['killCriteria'] = [];

  if (verifiedExhibits.length === 0) {
    killCriteria.push({
      code: 'NO_VERIFIED_EXHIBIT',
      severity: 'CRITICAL',
      statement: `Attach and verify at least one independent external exhibit demonstrating pain for ${persona}.`,
      status: 'OPEN',
    });
  }

  for (const challenge of openCritical.slice(0, 2)) {
    killCriteria.push({
      code: sanitizeShort(challenge.riskCode, 80) || 'OPEN_CRITICAL_CHALLENGE',
      severity: 'CRITICAL',
      statement:
        sanitizeShort(challenge.rationale, 240) ||
        'Resolve open critical challenge before advancing.',
      status: 'OPEN',
    });
  }

  const firstHigh = openHigh[0];

  if (openCritical.length === 0 && firstHigh !== undefined) {
    killCriteria.push({
      code: sanitizeShort(firstHigh.riskCode, 80) || 'OPEN_HIGH_CHALLENGE',
      severity: 'HIGH',
      statement:
        sanitizeShort(firstHigh.rationale, 240) || 'Address open high-severity challenge risk.',
      status: 'OPEN',
    });
  }

  killCriteria.push({
    code: roleMeta.code,
    severity: verdict === 'VIABLE' ? 'MEDIUM' : 'HIGH',
    statement: roleMeta.statement,
    status: 'OPEN',
  });

  const evidenceLedger: EvaluationOutput['evidenceLedger'] = [];

  const verifiedIds = verifiedExhibits.map((exhibit) => exhibit.id);

  const firstVerifiedId = verifiedIds[0];

  if (verifiedExhibits.length > 0 && firstVerifiedId !== undefined) {
    const distinctSignals = Array.from(
      new Set(verifiedExhibits.map((exhibit) => exhibit.signalType)),
    ).join(', ');

    evidenceLedger.push({
      tier: 'VERIFIED_FACT',
      claim: `${verifiedExhibits.length} verified exhibit(s) attached (${distinctSignals}) for "${title}".`,
      linkedExhibitIds: verifiedIds.slice(0, 8),
    });

    evidenceLedger.push({
      tier: 'INFERENCE',
      claim: `Attached verified evidence suggests initial signal for ${persona}, but durability and acquisition remain untested.`,
      linkedExhibitIds: [firstVerifiedId],
    });
  } else {
    evidenceLedger.push({
      tier: 'UNSUPPORTED',
      claim: `No verified external exhibits currently back the core claim in "${title}".`,
      linkedExhibitIds: [],
    });
  }

  if (unverifiedExhibits.length > 0) {
    evidenceLedger.push({
      tier: 'UNSUPPORTED',
      claim: `${unverifiedExhibits.length} additional exhibit(s) remain pending or unverified and are excluded from evidence strength.`,
      linkedExhibitIds: unverifiedExhibits.slice(0, 5).map((exhibit) => exhibit.id),
    });
  }

  const summary =
    verdict === 'FATAL_KILL'
      ? `Deterministic review of "${title}" recorded a confirmed fatal challenge; halt build scope unless assumptions change materially.`
      : verdict === 'CHALLENGED'
        ? `Deterministic review of "${title}" found ${openCritical.length} critical and ${openHigh.length} high open challenge(s) against ${verifiedExhibits.length} verified exhibit(s).`
        : verdict === 'NEEDS_EVIDENCE'
          ? `Deterministic review of "${title}" cannot advance without verified external exhibits (${unverifiedExhibits.length} unverified/pending attached).`
          : `Deterministic review of "${title}" recorded ${verifiedExhibits.length} verified exhibit(s) with no open critical/high blockers, though ${roleMeta.code} remains open.`;

  const evaluation = EvaluationOutputSchema.parse({
    panelRole: input.panelRole,
    verdict,
    summary,
    scores: {
      evidenceStrength,
      marketSignal,
      executionMoat,
      survivalRisk,
      composite,
    },
    killCriteria,
    evidenceLedger,
  });

  const nextExperiment: NextExperimentSuggestion =
    verifiedExhibits.length === 0
      ? {
          title: `Verify first external exhibit for ${title.slice(0, 80)}`,
          hypothesis: `Public complaints or pricing notes confirm ${persona} experience this problem regularly.`,
          successMetric: 'At least 1 third-party URL verified with a direct problem excerpt.',
          falsificationThreshold:
            'Zero independent public signals located after 10 structured searches.',
        }
      : {
          title: roleMeta.experimentTitle,
          hypothesis: `Addressing ${roleMeta.code} de-risks "${title.slice(0, 72)}" for ${persona}.`,
          successMetric: roleMeta.metric,
          falsificationThreshold: roleMeta.threshold,
        };

  return { evaluation, nextExperiment };
}

export function buildHeuristicDraftCritique(input: {
  caseData: HeuristicCaseInput;
  exhibits: ReadonlyArray<HeuristicExhibitInput>;
  challenges?: ReadonlyArray<HeuristicChallengeInput>;
}) {
  const title = sanitizeShort(input.caseData.title, 120) || 'Untitled case';

  const persona = sanitizeShort(input.caseData.targetPersona ?? '', 80);

  const category = sanitizeShort(input.caseData.category ?? '', 40) || 'software';

  const oneLiner = sanitizeShort(input.caseData.oneLiner, 200);

  const bodyText = sanitizeShort(input.caseData.bodyText ?? '', 400);

  const verifiedExhibits = input.exhibits.filter(
    (exhibit) => exhibit.verificationStatus === 'VERIFIED',
  );

  const unverifiedCount = input.exhibits.length - verifiedExhibits.length;

  const unclearScope = title.length < 12 || oneLiner.length < 25 || persona.length < 3;

  const readiness: DraftCritiqueOutput['readiness'] = unclearScope
    ? 'UNCLEAR_SCOPE'
    : verifiedExhibits.length === 0
      ? 'NEEDS_EVIDENCE'
      : 'READY';

  const personaLabel = persona || 'the target persona';

  const missingSignals: string[] = [];

  if (verifiedExhibits.length === 0) {
    missingSignals.push(
      `At least one verified independent exhibit proving recurring pain for ${personaLabel}.`,
    );
  }

  if (
    !verifiedExhibits.some(
      (exhibit) => exhibit.signalType === 'USER_COMPLAINT' || exhibit.signalType === 'FIELD_DATA',
    )
  ) {
    missingSignals.push('Direct user complaints or field data documenting manual workaround cost.');
  }

  if (!verifiedExhibits.some((exhibit) => exhibit.signalType === 'COMPETITOR_PRICING')) {
    missingSignals.push('Competitor pricing or concrete free substitute benchmark.');
  }

  if (bodyText.length < 40) {
    missingSignals.push('Case brief details explaining current workarounds and failure modes.');
  }

  if (missingSignals.length === 0) {
    missingSignals.push('Independent replication from a second organic acquisition channel.');
  }

  const weakAssumptions: string[] = [];

  if (persona.length < 3) {
    weakAssumptions.push('Target persona is too broad to reach and test within two weeks.');
  }

  if (unverifiedCount > 0) {
    weakAssumptions.push(
      `${unverifiedCount} attached exhibit(s) are unverified and cannot establish readiness yet.`,
    );
  }

  weakAssumptions.push(
    `Users in ${personaLabel} will switch away from existing manual workflows or free substitutes.`,
  );

  weakAssumptions.push(
    'An organic acquisition wedge exists without relying on paid acquisition or platform gatekeepers.',
  );

  const suggestedSearchQueries = [
    `"${title.slice(0, 60)}" workaround complaint`,
    `site:github.com ${persona ? `${persona} ` : ''}${category} issue`,
    `"${title.slice(0, 50)}" pricing alternative`,
  ];

  const nextExperiment: NextExperimentSuggestion =
    readiness === 'UNCLEAR_SCOPE'
      ? {
          title: 'Narrow persona and observable pain claim',
          hypothesis:
            'A specific persona with a measurable weekly bottleneck can be falsified fast.',
          successMetric: 'One-sentence claim names persona, workflow trigger, and cost of failure.',
          falsificationThreshold:
            'Cannot name 10 reachable people experiencing the issue this month.',
        }
      : verifiedExhibits.length === 0
        ? {
            title: `Verify first external exhibit for ${title.slice(0, 80)}`,
            hypothesis: `Public complaints or pricing notes confirm ${personaLabel} experience this pain regularly.`,
            successMetric: 'At least 1 third-party URL verified with a direct problem excerpt.',
            falsificationThreshold:
              'Zero independent public signals located after 10 structured searches.',
          }
        : {
            title: 'Test organic channel response rate',
            hypothesis: `${personaLabel} will share real workflow friction without paid incentives.`,
            successMetric: 'At least 3 substantive replies from 15 targeted outreach notes.',
            falsificationThreshold: 'Zero qualified replies after 20 targeted messages.',
          };

  const summary = `Deterministic draft critique for "${title}" — readiness: ${readiness} (${verifiedExhibits.length} verified, ${unverifiedCount} unverified/pending exhibit(s)).`;

  return DraftCritiqueOutputSchema.parse({
    readiness,
    missingSignals: missingSignals.slice(0, 8),
    weakAssumptions: weakAssumptions.slice(0, 8),
    suggestedSearchQueries: suggestedSearchQueries.slice(0, 6),
    summary,
    nextExperiment,
  });
}

export function buildHeuristicNarrative(input: {
  mode: 'evaluate' | 'draft' | 'copilot';
  caseData: HeuristicCaseInput;
  evaluation: EvaluationOutput;
  nextExperiment: NextExperimentSuggestion;
  prompt?: string;
}) {
  const title = sanitizeShort(input.caseData.title, 120) || 'Untitled case';

  const question = input.prompt ? sanitizeShort(input.prompt, 240) : '';

  if (input.mode === 'draft') {
    const oneLiner = sanitizeShort(input.caseData.oneLiner, 200);

    return [
      `Draft critique for "${title}" (deterministic fallback).`,
      oneLiner ? `Core claim: ${oneLiner}` : null,
      `Next falsification step: ${input.nextExperiment.title}. ${input.nextExperiment.falsificationThreshold}`,
    ]
      .filter((line): line is string => Boolean(line))
      .join('\n\n');
  }

  if (input.mode === 'copilot') {
    const verifiedCount = input.evaluation.evidenceLedger.filter(
      (entry) => entry.tier === 'VERIFIED_FACT',
    ).length;

    const topRisk = input.evaluation.killCriteria[0];

    return [
      `Copilot review for "${title}" (deterministic fallback).`,
      question ? `Question: "${question}"` : null,
      verifiedCount > 0
        ? `Evidence posture: ${input.evaluation.verdict} — ${input.evaluation.summary}`
        : 'Evidence posture: zero verified exhibits currently anchor this claim.',
      topRisk ? `Top open risk: ${topRisk.code} — ${topRisk.statement}` : null,
      `Fastest kill test: ${input.nextExperiment.title}. Kill if: ${input.nextExperiment.falsificationThreshold}`,
    ]
      .filter((line): line is string => Boolean(line))
      .join('\n\n');
  }

  return input.evaluation.summary;
}
