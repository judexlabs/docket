import { stripInvisibleAndComments } from '@judexlabs/docket-protocol';

interface ExhibitRecord {
  id?: string;
  signalType?: string;
  sourceUrl?: string;
  excerptText?: string;
  verificationStatus?: string;
  excerptMatchStatus?: string | null;
  httpStatus?: number | null;
}

interface ChallengeRecord {
  id?: string;
  basis?: string;
  riskCode?: string;
  severity?: string;
  rationale?: string;
  linkedExhibitIds?: string[];
  linkedExhibitIdsJson?: string;
  status?: string;
}

interface KillCriterionRecord {
  code?: string;
  severity?: string;
  statement?: string;
  status?: string;
}

interface EvaluationRecord {
  id?: string;
  panelRole?: string;
  modelId?: string;
  verdict?: string;
  summary?: string;
  killCriteria?: KillCriterionRecord[];
  killCriteriaJson?: string;
}

interface PrecedentRecord {
  id?: string;
  name?: string;
  repoUrl?: string | null;
  liveUrl?: string | null;
  outcome?: string;
  summary?: string;
  verificationStatus?: string;
}

export interface SimilarCaseItem {
  id: string;
  slug: string;
  title: string;
  oneLiner: string;
  lifecycleState: string;
  qualityTier: string;
  scoreComposite: number;
  dismissReason: string | null;
}

export interface CaseDossier {
  id: string;
  slug: string;
  title: string;
  oneLiner?: string;
  targetPersona?: string;
  category?: string;
  authorHandle?: string;
  authorName?: string;
  lifecycleState?: string;
  qualityTier?: string;
  scoreComposite?: number;
  scoreEvidence?: number;
  scoreMarket?: number;
  scoreMoat?: number;
  scoreRisk?: number;
  heatScore?: number;
  voteScore?: number;
  dismissReason?: string | null;
  exhibits?: ExhibitRecord[];
  challenges?: ChallengeRecord[];
  evaluations?: EvaluationRecord[];
  precedents?: PrecedentRecord[];
  comments?: unknown[];
}

const ANSI_ESCAPE_PATTERN = new RegExp(`${String.fromCharCode(0x1b)}\\[[0-9;]*[A-Za-z]`, 'g');

const CONTROL_CHAR_PATTERN = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(0x1f)}${String.fromCharCode(0x7f)}-${String.fromCharCode(0x9f)}]`,
  'g',
);

function cleanText(value: string | undefined | null) {
  if (typeof value !== 'string') {
    return '';
  }

  return stripInvisibleAndComments(value.replace(ANSI_ESCAPE_PATTERN, ''))
    .replace(CONTROL_CHAR_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseArrayField<T>(direct: T[] | undefined, rawJson: string | undefined) {
  if (Array.isArray(direct)) {
    return direct;
  }

  if (typeof rawJson !== 'string') {
    return [] as T[];
  }

  try {
    const parsed: unknown = JSON.parse(rawJson);

    return Array.isArray(parsed) ? (parsed as T[]) : ([] as T[]);
  } catch {
    return [] as T[];
  }
}

function formatScoreParts(dossier: CaseDossier) {
  const parts: string[] = [];

  if (typeof dossier.scoreComposite === 'number') {
    parts.push(`Composite: ${dossier.scoreComposite}`);
  }

  if (typeof dossier.scoreRisk === 'number') {
    parts.push(`Risk: ${dossier.scoreRisk}`);
  }

  if (typeof dossier.scoreEvidence === 'number') {
    parts.push(`Evidence: ${dossier.scoreEvidence}`);
  }

  if (typeof dossier.scoreMarket === 'number') {
    parts.push(`Market: ${dossier.scoreMarket}`);
  }

  if (typeof dossier.scoreMoat === 'number') {
    parts.push(`Moat: ${dossier.scoreMoat}`);
  }

  if (typeof dossier.heatScore === 'number') {
    parts.push(`Heat: ${dossier.heatScore}`);
  }

  if (typeof dossier.voteScore === 'number') {
    parts.push(`Votes: ${dossier.voteScore}`);
  }

  return parts;
}

function formatExhibitsSection(exhibits: ExhibitRecord[]) {
  if (exhibits.length === 0) {
    return ['Exhibits (0): none'];
  }

  const lines = [`Exhibits (${exhibits.length}):`];

  for (const exhibit of exhibits) {
    const verify = cleanText(exhibit.verificationStatus) || 'PENDING';
    const match = cleanText(exhibit.excerptMatchStatus) || 'UNCHECKED';
    const http = typeof exhibit.httpStatus === 'number' ? ` [HTTP ${exhibit.httpStatus}]` : '';

    lines.push(
      `  - [${verify} / ${match}] ${cleanText(exhibit.id)} (${cleanText(exhibit.signalType) || 'OTHER'}) ${cleanText(exhibit.sourceUrl)}${http}`,
    );

    const excerpt = cleanText(exhibit.excerptText);

    if (excerpt.length > 0) {
      lines.push(`    ${excerpt}`);
    }
  }

  return lines;
}

function formatChallengesSection(challenges: ChallengeRecord[]) {
  if (challenges.length === 0) {
    return ['Challenges (0): none'];
  }

  const lines = [`Challenges (${challenges.length}):`];

  for (const challenge of challenges) {
    const linked = parseArrayField<string>(
      challenge.linkedExhibitIds,
      challenge.linkedExhibitIdsJson,
    )
      .map(cleanText)
      .filter((id) => id.length > 0);

    const exhibitSuffix = linked.length > 0 ? ` [exhibits: ${linked.join(', ')}]` : '';

    lines.push(
      `  - [${cleanText(challenge.status) || 'OPEN'}] [${cleanText(challenge.severity) || 'MEDIUM'} · ${cleanText(challenge.basis) || 'HYPOTHESIS'}] ${cleanText(challenge.id)} ${cleanText(challenge.riskCode)}${exhibitSuffix}`,
    );

    const rationale = cleanText(challenge.rationale);

    if (rationale.length > 0) {
      lines.push(`    ${rationale}`);
    }
  }

  return lines;
}

function formatEvaluationsSection(evaluations: EvaluationRecord[]) {
  if (evaluations.length === 0) {
    return ['Evaluations (0): none'];
  }

  const lines = [`Evaluations (${evaluations.length}):`];

  for (const evaluation of evaluations) {
    const model = evaluation.modelId ? ` [model: ${cleanText(evaluation.modelId)}]` : '';

    lines.push(
      `  - [${cleanText(evaluation.verdict) || 'NEEDS_EVIDENCE'}] ${cleanText(evaluation.panelRole) || 'INTAKE_TRIAGE'} (${cleanText(evaluation.id)})${model}`,
    );

    const summary = cleanText(evaluation.summary);

    if (summary.length > 0) {
      lines.push(`    ${summary}`);
    }

    const criteria = parseArrayField<KillCriterionRecord>(
      evaluation.killCriteria,
      evaluation.killCriteriaJson,
    );

    if (criteria.length > 0) {
      lines.push('    Kill Criteria:');

      for (const criterion of criteria) {
        lines.push(
          `      * [${cleanText(criterion.status) || 'OPEN'} · ${cleanText(criterion.severity) || 'MEDIUM'}] ${cleanText(criterion.code)}: ${cleanText(criterion.statement)}`,
        );
      }
    }
  }

  return lines;
}

function formatPrecedentsSection(precedents: PrecedentRecord[]) {
  if (precedents.length === 0) {
    return ['Precedents (0): none'];
  }

  const lines = [`Precedents (${precedents.length}):`];

  for (const precedent of precedents) {
    const verification = cleanText(precedent.verificationStatus) || 'VERIFIED';
    const links: string[] = [];

    if (precedent.repoUrl) {
      links.push(`repo: ${cleanText(precedent.repoUrl)}`);
    }

    if (precedent.liveUrl) {
      links.push(`live: ${cleanText(precedent.liveUrl)}`);
    }

    const linkSuffix = links.length > 0 ? ` [${links.join(' | ')}]` : '';

    lines.push(
      `  - [${cleanText(precedent.outcome) || 'IN_PROGRESS'} · ${verification}] ${cleanText(precedent.name)} (${cleanText(precedent.id)})${linkSuffix}`,
    );

    const summary = cleanText(precedent.summary);

    if (summary.length > 0) {
      lines.push(`    ${summary}`);
    }
  }

  return lines;
}

export function formatCaseDossier(dossier: CaseDossier) {
  const lines: string[] = [`${cleanText(dossier.title)} (${cleanText(dossier.slug)})`];

  const meta = [
    `State: ${cleanText(dossier.lifecycleState) || 'UNKNOWN'}`,
    `Tier: ${cleanText(dossier.qualityTier) || 'UNKNOWN'}`,
  ];

  if (dossier.category) {
    meta.push(`Category: ${cleanText(dossier.category)}`);
  }

  lines.push(meta.join(' | '));

  const contextParts: string[] = [];

  if (dossier.targetPersona) {
    contextParts.push(`Persona: ${cleanText(dossier.targetPersona)}`);
  }

  if (dossier.authorHandle) {
    const nameSuffix = dossier.authorName ? ` (${cleanText(dossier.authorName)})` : '';

    contextParts.push(`Author: @${cleanText(dossier.authorHandle)}${nameSuffix}`);
  }

  if (contextParts.length > 0) {
    lines.push(contextParts.join(' | '));
  }

  const oneLiner = cleanText(dossier.oneLiner);

  if (oneLiner.length > 0) {
    lines.push(oneLiner);
  }

  const dismissReason = cleanText(dossier.dismissReason);

  if (dismissReason.length > 0) {
    lines.push(`Dismiss Reason: ${dismissReason}`);
  }

  const scores = formatScoreParts(dossier);

  if (scores.length > 0) {
    lines.push(`Scores: ${scores.join(' | ')}`);
  }

  lines.push(
    '',
    ...formatExhibitsSection(dossier.exhibits ?? []),
    '',
    ...formatChallengesSection(dossier.challenges ?? []),
    '',
    ...formatEvaluationsSection(dossier.evaluations ?? []),
    '',
    ...formatPrecedentsSection(dossier.precedents ?? []),
  );

  if (Array.isArray(dossier.comments) && dossier.comments.length > 0) {
    lines.push('', `Comments: ${dossier.comments.length}`);
  }

  return lines.join('\n');
}

export function formatSimilarCases(items: SimilarCaseItem[]) {
  if (items.length === 0) {
    return 'No similar cases found.';
  }

  const lines: string[] = [];

  for (const item of items) {
    lines.push(
      `[${cleanText(item.lifecycleState)}] ${cleanText(item.slug)} — ${cleanText(item.title)} (${item.scoreComposite})`,
    );

    const reason = cleanText(item.dismissReason);

    if (reason.length > 0) {
      lines.push(`  Dismiss Reason: ${reason}`);
    }
  }

  return lines.join('\n');
}
