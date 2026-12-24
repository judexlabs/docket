// WARNING: Keep schema.ts in sync with hand-authored ./migrations/*.sql (FTS5 + triggers).
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from 'drizzle-orm/sqlite-core';

export const user = sqliteTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
    image: text('image'),
    handle: text('handle').notNull().unique(),
    reputationScore: integer('reputation_score').notNull().default(0),
    role: text('role').notNull().default('user'),
    banned: integer('banned', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [check('user_role_check', sql`${table.role} IN ('user', 'mod', 'admin')`)],
);

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

export const apikey = sqliteTable(
  'apikey',
  {
    id: text('id').primaryKey(),
    configId: text('config_id').notNull().default('default'),
    name: text('name'),
    start: text('start'),
    prefix: text('prefix'),
    key: text('key').notNull(),
    referenceId: text('reference_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    refillInterval: integer('refill_interval'),
    refillAmount: integer('refill_amount'),
    lastRefillAt: integer('last_refill_at', { mode: 'timestamp_ms' }),
    enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
    rateLimitEnabled: integer('rate_limit_enabled', { mode: 'boolean' }).notNull().default(true),
    rateLimitTimeWindow: integer('rate_limit_time_window'),
    rateLimitMax: integer('rate_limit_max'),
    requestCount: integer('request_count').notNull().default(0),
    remaining: integer('remaining'),
    lastRequest: integer('last_request', { mode: 'timestamp_ms' }),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
    permissions: text('permissions'),
    metadata: text('metadata'),
  },
  (table) => [
    index('apikey_config_id_idx').on(table.configId),
    index('apikey_reference_id_idx').on(table.referenceId),
    index('apikey_key_idx').on(table.key),
  ],
);

export const rateLimit = sqliteTable('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: integer('last_request').notNull(),
});

export const rateLimitBuckets = sqliteTable(
  'rate_limit_buckets',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    windowStart: integer('window_start').notNull(),
    count: integer('count').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.action, table.windowStart] }),
    index('rate_limit_buckets_window_idx').on(table.windowStart),
  ],
);

export const dailyBudgets = sqliteTable(
  'daily_budgets',
  {
    dateUtc: text('date_utc').notNull(),
    resource: text('resource').notNull(),
    usedCount: integer('used_count').notNull().default(0),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.dateUtc, table.resource] }),
    check(
      'daily_budgets_resource_check',
      sql`${table.resource} IN ('ai_eval', 'ai_copilot', 'browser_run', 'workflow_run')`,
    ),
  ],
);

export const exhibitUrlCache = sqliteTable(
  'exhibit_url_cache',
  {
    normalizedUrlHash: text('normalized_url_hash').primaryKey(),
    normalizedUrl: text('normalized_url').notNull(),
    httpStatus: integer('http_status'),
    snapshotSha256: text('snapshot_sha256').notNull(),
    excerptPreview: text('excerpt_preview').notNull(),
    verificationStatus: text('verification_status').notNull(),
    fetchSource: text('fetch_source').notNull().default('fetch'),
    expiresAt: integer('expires_at').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('exhibit_url_cache_expires_idx').on(table.expiresAt),
    check(
      'exhibit_url_cache_status_check',
      sql`${table.verificationStatus} IN ('PENDING', 'VERIFIED', 'UNVERIFIED')`,
    ),
    check(
      'exhibit_url_cache_fetch_source_check',
      sql`${table.fetchSource} IN ('fetch', 'browser')`,
    ),
  ],
);

export const cases = sqliteTable(
  'cases',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    oneLiner: text('one_liner').notNull(),
    targetPersona: text('target_persona').notNull(),
    category: text('category').notNull(),
    bodyJson: text('body_json').notNull(),
    bodyText: text('body_text').notNull(),
    lifecycleState: text('lifecycle_state').notNull().default('FILED'),
    qualityTier: text('quality_tier').notNull().default('UNVERIFIED'),
    scoreComposite: integer('score_composite').notNull().default(0),
    scoreEvidence: integer('score_evidence').notNull().default(0),
    scoreMarket: integer('score_market').notNull().default(0),
    scoreMoat: integer('score_moat').notNull().default(0),
    scoreRisk: integer('score_risk').notNull().default(50),
    heatScore: real('heat_score').notNull().default(0),
    exhibitCount: integer('exhibit_count').notNull().default(0),
    verifiedExhibitCount: integer('verified_exhibit_count').notNull().default(0),
    challengeCount: integer('challenge_count').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    precedentCount: integer('precedent_count').notNull().default(0),
    voteScore: integer('vote_score').notNull().default(0),
    dismissReason: text('dismiss_reason'),
    hiddenAt: integer('hidden_at'),
    hiddenReason: text('hidden_reason'),
    deletedAt: integer('deleted_at'),
    editedAt: integer('edited_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('cases_heat_id_idx').on(table.heatScore, table.id),
    index('cases_lifecycle_heat_idx').on(table.lifecycleState, table.heatScore),
    index('cases_category_heat_idx').on(table.category, table.heatScore),
    index('cases_created_at_idx').on(table.createdAt),
    index('cases_author_id_idx').on(table.authorId),
    index('cases_lifecycle_score_id_idx').on(table.lifecycleState, table.scoreComposite, table.id),
    index('cases_lifecycle_updated_id_idx').on(table.lifecycleState, table.updatedAt, table.id),
    index('cases_author_created_idx').on(table.authorId, table.createdAt),
    check(
      'cases_lifecycle_state_check',
      sql`${table.lifecycleState} IN ('FILED', 'EXAMINING', 'VIABLE', 'CHALLENGED', 'DISMISSED', 'PRECEDENT')`,
    ),
    check(
      'cases_quality_tier_check',
      sql`${table.qualityTier} IN ('UNVERIFIED', 'EVIDENCED', 'STRESS_TESTED', 'PRECEDENT_BACKED')`,
    ),
  ],
);

export const exhibits = sqliteTable(
  'exhibits',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    signalType: text('signal_type').notNull(),
    sourceUrl: text('source_url').notNull(),
    excerptText: text('excerpt_text').notNull(),
    snapshotSha256: text('snapshot_sha256').notNull(),
    r2SnapshotKey: text('r2_snapshot_key'),
    httpStatus: integer('http_status'),
    verificationStatus: text('verification_status').notNull().default('PENDING'),
    excerptMatchStatus: text('excerpt_match_status').notNull().default('PENDING'),
    excerptMatchScore: real('excerpt_match_score'),
    fetchedPreview: text('fetched_preview'),
    verificationNote: text('verification_note'),
    capturedAt: integer('captured_at').notNull(),
    verifiedAt: integer('verified_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('exhibits_case_id_idx').on(table.caseId),
    index('exhibits_status_created_idx').on(table.verificationStatus, table.createdAt),
    index('exhibits_author_created_idx').on(table.authorId, table.createdAt),
    check(
      'exhibits_signal_type_check',
      sql`${table.signalType} IN ('USER_COMPLAINT', 'COMPETITOR_PRICING', 'SEARCH_TREND', 'OPEN_ISSUE', 'FIELD_DATA', 'OTHER')`,
    ),
    check(
      'exhibits_verification_status_check',
      sql`${table.verificationStatus} IN ('PENDING', 'VERIFIED', 'UNVERIFIED')`,
    ),
    check(
      'exhibits_excerpt_match_status_check',
      sql`${table.excerptMatchStatus} IN ('PENDING', 'EXACT', 'PARTIAL', 'MISMATCH', 'UNCHECKED')`,
    ),
  ],
);

export const challenges = sqliteTable(
  'challenges',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    basis: text('basis').notNull(),
    riskCode: text('risk_code').notNull(),
    severity: text('severity').notNull(),
    rationale: text('rationale').notNull(),
    linkedExhibitIdsJson: text('linked_exhibit_ids_json').notNull().default('[]'),
    status: text('status').notNull().default('OPEN'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('challenges_case_id_idx').on(table.caseId),
    index('challenges_author_created_idx').on(table.authorId, table.createdAt),
    check('challenges_basis_check', sql`${table.basis} IN ('EVIDENCE', 'HYPOTHESIS')`),
    check('challenges_severity_check', sql`${table.severity} IN ('CRITICAL', 'HIGH', 'MEDIUM')`),
    check(
      'challenges_status_check',
      sql`${table.status} IN ('OPEN', 'ADDRESSED', 'CONFIRMED_FATAL')`,
    ),
  ],
);

export const panelRuns = sqliteTable(
  'panel_runs',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    triggeredBy: text('triggered_by')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('QUEUED'),
    seatsCompleted: integer('seats_completed').notNull().default(0),
    seatsTotal: integer('seats_total').notNull().default(4),
    evaluationIdsJson: text('evaluation_ids_json').notNull().default('[]'),
    consensusVerdict: text('consensus_verdict'),
    synthesisJson: text('synthesis_json'),
    errorMessage: text('error_message'),
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
  },
  (table) => [
    index('panel_runs_case_created_idx').on(table.caseId, table.createdAt),
    check(
      'panel_runs_status_check',
      sql`${table.status} IN ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED')`,
    ),
    check(
      'panel_runs_verdict_check',
      sql`${table.consensusVerdict} IS NULL OR ${table.consensusVerdict} IN ('VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE')`,
    ),
  ],
);

export const evaluations = sqliteTable(
  'evaluations',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    panelRole: text('panel_role').notNull(),
    modelId: text('model_id').notNull(),
    verdict: text('verdict').notNull(),
    scoresJson: text('scores_json').notNull(),
    killCriteriaJson: text('kill_criteria_json').notNull(),
    evidenceLedgerJson: text('evidence_ledger_json').notNull(),
    summary: text('summary').notNull(),
    openuiSpec: text('openui_spec').notNull(),
    panelRunId: text('panel_run_id').references(() => panelRuns.id, { onDelete: 'set null' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('evaluations_case_role_idx').on(table.caseId, table.panelRole, table.createdAt),
    index('evaluations_panel_run_idx').on(table.panelRunId),
    check(
      'evaluations_panel_role_check',
      sql`${table.panelRole} IN ('INTAKE_TRIAGE', 'DISTRIBUTION_RED_TEAM', 'MONETIZATION_RED_TEAM', 'MOAT_RED_TEAM')`,
    ),
    check(
      'evaluations_verdict_check',
      sql`${table.verdict} IN ('VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE')`,
    ),
  ],
);

export const comments = sqliteTable(
  'comments',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    parentId: text('parent_id'),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    bodyJson: text('body_json').notNull(),
    bodyText: text('body_text').notNull(),
    hiddenAt: integer('hidden_at'),
    deletedAt: integer('deleted_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [index('comments_case_created_idx').on(table.caseId, table.createdAt)],
);

export const precedents = sqliteTable(
  'precedents',
  {
    id: text('id').primaryKey(),
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    authorId: text('author_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    repoUrl: text('repo_url'),
    liveUrl: text('live_url'),
    outcome: text('outcome').notNull(),
    summary: text('summary').notNull(),
    verificationStatus: text('verification_status').notNull().default('PENDING'),
    verifiedBy: text('verified_by').references(() => user.id, { onDelete: 'set null' }),
    verifiedAt: integer('verified_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('precedents_case_id_idx').on(table.caseId),
    index('precedents_status_created_idx').on(table.verificationStatus, table.createdAt),
    index('precedents_author_created_idx').on(table.authorId, table.createdAt),
    check(
      'precedents_outcome_check',
      sql`${table.outcome} IN ('SHIPPED_ACTIVE', 'SHIPPED_PIVOTED', 'SHUTDOWN_CONFIRMED_KILL', 'IN_PROGRESS')`,
    ),
    check(
      'precedents_verification_status_check',
      sql`${table.verificationStatus} IN ('PENDING', 'VERIFIED', 'REJECTED')`,
    ),
  ],
);

export const caseVotes = sqliteTable(
  'case_votes',
  {
    caseId: text('case_id')
      .notNull()
      .references(() => cases.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    value: integer('value').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.caseId, table.userId] }),
    check('case_votes_value_check', sql`${table.value} IN (-1, 1)`),
  ],
);

export const reputationEvents = sqliteTable(
  'reputation_events',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    delta: integer('delta').notNull(),
    reason: text('reason').notNull(),
    refId: text('ref_id'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    index('reputation_events_user_idx').on(table.userId, table.createdAt),
    index('reputation_events_lookup_idx').on(table.userId, table.reason, table.refId),
  ],
);
