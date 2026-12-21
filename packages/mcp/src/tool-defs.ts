import {
  type ChallengeBasis,
  type ChallengeSeverity,
  type ChallengeStatus,
  type EvaluationVerdict,
  type EvidenceLedgerEntry,
  type KillCriterion,
  type LifecycleState,
  type PanelRole,
  type PrecedentOutcome,
  type QualityTier,
  type SignalType,
  type VerificationStatus,
  formatMcpCasePayload,
  spotlightUntrusted,
} from '@judexlabs/docket-protocol';

export const TOOL_LIST = [
  {
    name: 'docket_search_cases',
    description:
      'Search public Docket cases by keyword, category, and sort order. External fields are wrapped in random Spotlighting delimiters.',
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
      'Fetch a full Docket case dossier by slug with spotlighted exhibits, challenges, evaluations, precedents, and comments.',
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
    name: 'docket_file_case',
    description:
      'File a new public Docket case. Requires DOCKET_API_KEY (or ~/.docket/config.json) with mcp:write and cases:write scopes.',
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
      'Attach an evidence exhibit with a public URL and concise excerpt to a Docket case. Requires mcp:write and cases:write.',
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
      'File a structured challenge against a Docket case. EVIDENCE challenges require at least one linked exhibit ID.',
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
    description: 'Record a real-world precedent linked to a Docket case.',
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
] as const;

function asString(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function safeParseArray<T>(raw: unknown) {
  if (Array.isArray(raw)) {
    return raw as T[];
  }

  if (typeof raw !== 'string') {
    return [] as T[];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;

    return Array.isArray(parsed) ? (parsed as T[]) : ([] as T[]);
  } catch {
    return [] as T[];
  }
}

export function spotlightCaseRow(row: Record<string, unknown>) {
  const wrapped = formatMcpCasePayload({
    id: asString(row.id),
    slug: asString(row.slug),
    title: asString(row.title),
    oneLiner: asString(row.oneLiner),
    targetPersona: asString(row.targetPersona),
    category: asString(row.category),
    lifecycleState: asString(row.lifecycleState, 'FILED') as LifecycleState,
    qualityTier: asString(row.qualityTier, 'UNVERIFIED') as QualityTier,
    bodyText: typeof row.bodyText === 'string' ? row.bodyText : undefined,
    exhibits: safeParseArray<Record<string, unknown>>(row.exhibits).map((exhibit) => ({
      id: asString(exhibit.id),
      signalType: asString(exhibit.signalType, 'OTHER') as SignalType,
      sourceUrl: asString(exhibit.sourceUrl),
      excerptText: asString(exhibit.excerptText),
      snapshotSha256: typeof exhibit.snapshotSha256 === 'string' ? exhibit.snapshotSha256 : null,
      verificationStatus: asString(exhibit.verificationStatus, 'PENDING') as VerificationStatus,
      httpStatus: typeof exhibit.httpStatus === 'number' ? exhibit.httpStatus : null,
    })),
    challenges: safeParseArray<Record<string, unknown>>(row.challenges).map((challenge) => ({
      id: asString(challenge.id),
      basis: asString(challenge.basis, 'HYPOTHESIS') as ChallengeBasis,
      riskCode: asString(challenge.riskCode),
      severity: asString(challenge.severity, 'MEDIUM') as ChallengeSeverity,
      rationale: asString(challenge.rationale),
      linkedExhibitIds: safeParseArray<string>(
        challenge.linkedExhibitIds ?? challenge.linkedExhibitIdsJson,
      ),
      status: asString(challenge.status, 'OPEN') as ChallengeStatus,
    })),
    evaluations: safeParseArray<Record<string, unknown>>(row.evaluations).map((evaluation) => ({
      id: asString(evaluation.id),
      panelRole: asString(evaluation.panelRole, 'INTAKE_TRIAGE') as PanelRole,
      verdict: asString(evaluation.verdict, 'NEEDS_EVIDENCE') as EvaluationVerdict,
      summary: asString(evaluation.summary),
      killCriteria: safeParseArray<KillCriterion>(
        evaluation.killCriteria ?? evaluation.killCriteriaJson,
      ),
      evidenceLedger: safeParseArray<EvidenceLedgerEntry>(
        evaluation.evidenceLedger ?? evaluation.evidenceLedgerJson,
      ),
    })),
    precedents: safeParseArray<Record<string, unknown>>(row.precedents).map((precedent) => ({
      id: asString(precedent.id),
      name: asString(precedent.name),
      repoUrl: typeof precedent.repoUrl === 'string' ? precedent.repoUrl : undefined,
      liveUrl: typeof precedent.liveUrl === 'string' ? precedent.liveUrl : undefined,
      outcome: asString(precedent.outcome, 'IN_PROGRESS') as PrecedentOutcome,
      summary: asString(precedent.summary),
    })),
  });

  const nonceMatch = /^<<<DOCKET_UNTRUSTED_([0-9a-f]{16})>>>$/.exec(wrapped.delimiter);

  const nonce = nonceMatch?.[1];

  const comments = safeParseArray<Record<string, unknown>>(row.comments).map((comment) => ({
    id: asString(comment.id),
    parentId: typeof comment.parentId === 'string' ? comment.parentId : null,
    bodyText: spotlightUntrusted(asString(comment.bodyText), nonce ? { nonce } : undefined).wrapped,
    createdAt: typeof comment.createdAt === 'number' ? comment.createdAt : undefined,
  }));

  return {
    ...wrapped,
    ...(comments.length > 0 ? { comments } : {}),
    scoreComposite: typeof row.scoreComposite === 'number' ? row.scoreComposite : undefined,
    heatScore: typeof row.heatScore === 'number' ? row.heatScore : undefined,
  };
}
