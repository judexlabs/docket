import { stripInvisibleAndComments } from './sanitize.ts';
import type { CaseExport } from './schemas.ts';

function cleanInline(value: string) {
  return stripInvisibleAndComments(value).replace(/\s+/g, ' ').trim();
}

function escapeCell(value: string) {
  return cleanInline(value).replaceAll('|', '\\|');
}

function formatBlockquote(value: string) {
  const cleaned = stripInvisibleAndComments(value).trim();

  if (cleaned.length === 0) {
    return '>';
  }

  return cleaned
    .split('\n')
    .map((line) => `> ${line}`)
    .join('\n');
}

function formatExhibits(exhibits: CaseExport['exhibits']) {
  const lines: string[] = ['## Exhibits', ''];

  if (exhibits.length === 0) {
    lines.push('None recorded.', '');

    return lines;
  }

  lines.push(
    '| ID | Signal | Verification | Match Status | HTTP | Source |',
    '| --- | --- | --- | --- | --- | --- |',
  );

  for (const exhibit of exhibits) {
    const matchStatus = exhibit.excerptMatchStatus ?? 'UNCHECKED';
    const httpStatus = exhibit.httpStatus === null ? '—' : String(exhibit.httpStatus);

    lines.push(
      `| \`${escapeCell(exhibit.id)}\` | ${exhibit.signalType} | ${exhibit.verificationStatus} | ${matchStatus} | ${httpStatus} | ${escapeCell(exhibit.sourceUrl)} |`,
    );
  }

  lines.push('');

  for (const exhibit of exhibits) {
    lines.push(
      `### ${cleanInline(exhibit.id)} (${exhibit.signalType} · ${exhibit.verificationStatus} · ${exhibit.excerptMatchStatus ?? 'UNCHECKED'})`,
      '',
      `- **Source:** ${cleanInline(exhibit.sourceUrl)}`,
      `- **SHA-256:** \`${exhibit.snapshotSha256}\``,
      `- **Captured:** ${exhibit.capturedAt}`,
    );

    if (exhibit.verifiedAt !== null) {
      lines.push(`- **Verified:** ${exhibit.verifiedAt}`);
    }

    lines.push('', formatBlockquote(exhibit.excerptText), '');
  }

  return lines;
}

function formatChallenges(challenges: CaseExport['challenges']) {
  const lines: string[] = ['## Challenges', ''];

  if (challenges.length === 0) {
    lines.push('None recorded.', '');

    return lines;
  }

  for (const challenge of challenges) {
    const exhibits =
      challenge.linkedExhibitIds.length > 0 ? challenge.linkedExhibitIds.join(', ') : 'None';

    lines.push(
      `### ${cleanInline(challenge.id)} — ${cleanInline(challenge.riskCode)} (${challenge.severity} · ${challenge.basis} · ${challenge.status})`,
      '',
      `- **Linked Exhibits:** ${cleanInline(exhibits)}`,
      `- **Created:** ${challenge.createdAt}`,
      '',
      formatBlockquote(challenge.rationale),
      '',
    );
  }

  return lines;
}

function formatEvaluations(evaluations: CaseExport['evaluations']) {
  const lines: string[] = ['## Evaluations', ''];

  if (evaluations.length === 0) {
    lines.push('None recorded.', '');

    return lines;
  }

  for (const evaluation of evaluations) {
    lines.push(
      `### ${cleanInline(evaluation.id)} — ${evaluation.panelRole} (${evaluation.verdict})`,
      '',
      `- **Created:** ${evaluation.createdAt}`,
      `- **Scores:** Composite ${evaluation.scores.composite}, Evidence ${evaluation.scores.evidenceStrength}, Market ${evaluation.scores.marketSignal}, Moat ${evaluation.scores.executionMoat}, Risk ${evaluation.scores.survivalRisk}`,
      '',
      formatBlockquote(evaluation.summary),
      '',
    );

    if (evaluation.killCriteria.length > 0) {
      lines.push('**Kill Criteria**', '');

      for (const criterion of evaluation.killCriteria) {
        lines.push(
          `- \`${cleanInline(criterion.code)}\` (${criterion.severity} · ${criterion.status}): ${cleanInline(criterion.statement)}`,
        );
      }

      lines.push('');
    }

    if (evaluation.evidenceLedger.length > 0) {
      lines.push('**Evidence Ledger**', '');

      for (const entry of evaluation.evidenceLedger) {
        const linked =
          entry.linkedExhibitIds.length > 0 ? ` [${entry.linkedExhibitIds.join(', ')}]` : '';

        lines.push(`- **${entry.tier}:** ${cleanInline(entry.claim)}${cleanInline(linked)}`);
      }

      lines.push('');
    }
  }

  return lines;
}

function formatPrecedents(precedents: CaseExport['precedents']) {
  const lines: string[] = ['## Precedents', ''];

  if (precedents.length === 0) {
    lines.push('None recorded.', '');

    return lines;
  }

  for (const precedent of precedents) {
    const verification = precedent.verificationStatus ?? 'VERIFIED';

    lines.push(
      `### ${cleanInline(precedent.id)} — ${cleanInline(precedent.name)} (${precedent.outcome} · ${verification})`,
      '',
      `- **Created:** ${precedent.createdAt}`,
    );

    if (precedent.repoUrl !== undefined) {
      lines.push(`- **Repository:** ${cleanInline(precedent.repoUrl)}`);
    }

    if (precedent.liveUrl !== undefined) {
      lines.push(`- **Live URL:** ${cleanInline(precedent.liveUrl)}`);
    }

    lines.push('', formatBlockquote(precedent.summary), '');
  }

  return lines;
}

export function formatCaseExportMarkdown(exported: CaseExport) {
  const lines: string[] = [
    `# ${cleanInline(exported.title)}`,
    '',
    cleanInline(exported.oneLiner),
    '',
    `- **Case ID:** \`${cleanInline(exported.id)}\``,
    `- **Slug:** \`${cleanInline(exported.slug)}\``,
    `- **Lifecycle State:** ${exported.lifecycleState}`,
    `- **Quality Tier:** ${exported.qualityTier}`,
    `- **Category:** ${cleanInline(exported.category)}`,
    `- **Target Persona:** ${cleanInline(exported.targetPersona)}`,
    `- **Vote Score:** ${exported.voteScore}`,
    `- **Schema Version:** ${exported.schemaVersion}`,
    `- **Created:** ${exported.createdAt}`,
    `- **Updated:** ${exported.updatedAt}`,
  ];

  if (exported.editedAt !== undefined && exported.editedAt !== null) {
    lines.push(`- **Edited:** ${exported.editedAt}`);
  }

  lines.push('');

  if (exported.dismissReason !== undefined && exported.dismissReason !== null) {
    lines.push(`> **Dismiss Reason:** ${cleanInline(exported.dismissReason)}`, '');
  }

  lines.push(
    '## Scores',
    '',
    '| Dimension | Value |',
    '| --- | --- |',
    `| Composite | ${exported.scores.composite} |`,
    `| Evidence Strength | ${exported.scores.evidenceStrength} |`,
    `| Market Signal | ${exported.scores.marketSignal} |`,
    `| Execution Moat | ${exported.scores.executionMoat} |`,
    `| Survival Risk | ${exported.scores.survivalRisk} |`,
    `| Heat Score | ${exported.scores.heatScore} |`,
    '',
    ...formatExhibits(exported.exhibits),
    ...formatChallenges(exported.challenges),
    ...formatEvaluations(exported.evaluations),
    ...formatPrecedents(exported.precedents),
    '---',
    '',
    `License: CC BY-SA 4.0 (\`${exported.license}\`). ${cleanInline(exported.attributionNote)}`,
    '',
  );

  return lines.join('\n');
}
