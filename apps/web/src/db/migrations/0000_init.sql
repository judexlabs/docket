-- Docket D1 initial schema (SQLite + FTS5)

CREATE TABLE `user` (
  `id` text PRIMARY KEY NOT NULL,
  `name` text NOT NULL,
  `email` text NOT NULL UNIQUE,
  `email_verified` integer DEFAULT false NOT NULL,
  `image` text,
  `handle` text NOT NULL UNIQUE,
  `reputation_score` integer DEFAULT 0 NOT NULL,
  `role` text DEFAULT 'user' NOT NULL,
  `banned` integer DEFAULT false NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  CONSTRAINT `user_role_check` CHECK (`role` IN ('user', 'mod', 'admin'))
);

CREATE TABLE `session` (
  `id` text PRIMARY KEY NOT NULL,
  `expires_at` integer NOT NULL,
  `token` text NOT NULL UNIQUE,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `ip_address` text,
  `user_agent` text,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE
);
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);

CREATE TABLE `account` (
  `id` text PRIMARY KEY NOT NULL,
  `account_id` text NOT NULL,
  `provider_id` text NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `access_token` text,
  `refresh_token` text,
  `id_token` text,
  `access_token_expires_at` integer,
  `refresh_token_expires_at` integer,
  `scope` text,
  `password` text,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);

CREATE TABLE `verification` (
  `id` text PRIMARY KEY NOT NULL,
  `identifier` text NOT NULL,
  `value` text NOT NULL,
  `expires_at` integer NOT NULL,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);

CREATE TABLE `apikey` (
  `id` text PRIMARY KEY NOT NULL,
  `config_id` text DEFAULT 'default' NOT NULL,
  `name` text,
  `start` text,
  `prefix` text,
  `key` text NOT NULL,
  `reference_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `refill_interval` integer,
  `refill_amount` integer,
  `last_refill_at` integer,
  `enabled` integer DEFAULT true NOT NULL,
  `rate_limit_enabled` integer DEFAULT true NOT NULL,
  `rate_limit_time_window` integer,
  `rate_limit_max` integer,
  `request_count` integer DEFAULT 0 NOT NULL,
  `remaining` integer,
  `last_request` integer,
  `expires_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  `permissions` text,
  `metadata` text
);
CREATE INDEX `apikey_reference_id_idx` ON `apikey` (`reference_id`);
CREATE INDEX `apikey_key_idx` ON `apikey` (`key`);

CREATE TABLE `rate_limit_buckets` (
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `action` text NOT NULL,
  `window_start` integer NOT NULL,
  `count` integer DEFAULT 0 NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`user_id`, `action`, `window_start`)
);

CREATE TABLE `daily_budgets` (
  `date_utc` text NOT NULL,
  `resource` text NOT NULL,
  `used_count` integer DEFAULT 0 NOT NULL,
  `updated_at` integer NOT NULL,
  PRIMARY KEY (`date_utc`, `resource`),
  CONSTRAINT `daily_budgets_resource_check` CHECK (`resource` IN ('ai_eval', 'ai_copilot', 'browser_run', 'workflow_run'))
);

CREATE TABLE `exhibit_url_cache` (
  `normalized_url_hash` text PRIMARY KEY NOT NULL,
  `normalized_url` text NOT NULL,
  `http_status` integer,
  `snapshot_sha256` text NOT NULL,
  `excerpt_preview` text NOT NULL,
  `verification_status` text NOT NULL,
  `expires_at` integer NOT NULL,
  `created_at` integer NOT NULL,
  CONSTRAINT `exhibit_url_cache_status_check` CHECK (`verification_status` IN ('PENDING', 'VERIFIED', 'UNVERIFIED'))
);
CREATE INDEX `exhibit_url_cache_expires_idx` ON `exhibit_url_cache` (`expires_at`);

CREATE TABLE `cases` (
  `id` text PRIMARY KEY NOT NULL,
  `slug` text NOT NULL UNIQUE,
  `author_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `title` text NOT NULL,
  `one_liner` text NOT NULL,
  `target_persona` text NOT NULL,
  `category` text NOT NULL,
  `body_json` text NOT NULL,
  `body_text` text NOT NULL,
  `lifecycle_state` text DEFAULT 'FILED' NOT NULL,
  `quality_tier` text DEFAULT 'UNVERIFIED' NOT NULL,
  `score_composite` integer DEFAULT 0 NOT NULL,
  `score_evidence` integer DEFAULT 0 NOT NULL,
  `score_market` integer DEFAULT 0 NOT NULL,
  `score_moat` integer DEFAULT 0 NOT NULL,
  `score_risk` integer DEFAULT 50 NOT NULL,
  `heat_score` real DEFAULT 0 NOT NULL,
  `exhibit_count` integer DEFAULT 0 NOT NULL,
  `verified_exhibit_count` integer DEFAULT 0 NOT NULL,
  `challenge_count` integer DEFAULT 0 NOT NULL,
  `comment_count` integer DEFAULT 0 NOT NULL,
  `precedent_count` integer DEFAULT 0 NOT NULL,
  `vote_score` integer DEFAULT 0 NOT NULL,
  `hidden_at` integer,
  `hidden_reason` text,
  `deleted_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL,
  CONSTRAINT `cases_lifecycle_state_check` CHECK (`lifecycle_state` IN ('FILED', 'EXAMINING', 'VIABLE', 'CHALLENGED', 'DISMISSED', 'PRECEDENT')),
  CONSTRAINT `cases_quality_tier_check` CHECK (`quality_tier` IN ('UNVERIFIED', 'EVIDENCED', 'STRESS_TESTED', 'PRECEDENT_BACKED'))
);
CREATE INDEX `cases_heat_id_idx` ON `cases` (`heat_score`, `id`);
CREATE INDEX `cases_lifecycle_heat_idx` ON `cases` (`lifecycle_state`, `heat_score`);
CREATE INDEX `cases_category_heat_idx` ON `cases` (`category`, `heat_score`);
CREATE INDEX `cases_created_at_idx` ON `cases` (`created_at`);
CREATE INDEX `cases_author_id_idx` ON `cases` (`author_id`);

CREATE TABLE `exhibits` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `author_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `signal_type` text NOT NULL,
  `source_url` text NOT NULL,
  `excerpt_text` text NOT NULL,
  `snapshot_sha256` text NOT NULL,
  `r2_snapshot_key` text,
  `http_status` integer,
  `verification_status` text DEFAULT 'PENDING' NOT NULL,
  `captured_at` integer NOT NULL,
  `verified_at` integer,
  `created_at` integer NOT NULL,
  CONSTRAINT `exhibits_signal_type_check` CHECK (`signal_type` IN ('USER_COMPLAINT', 'COMPETITOR_PRICING', 'SEARCH_TREND', 'OPEN_ISSUE', 'FIELD_DATA', 'OTHER')),
  CONSTRAINT `exhibits_verification_status_check` CHECK (`verification_status` IN ('PENDING', 'VERIFIED', 'UNVERIFIED'))
);
CREATE INDEX `exhibits_case_id_idx` ON `exhibits` (`case_id`);

CREATE TABLE `challenges` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `author_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `basis` text NOT NULL,
  `risk_code` text NOT NULL,
  `severity` text NOT NULL,
  `rationale` text NOT NULL,
  `linked_exhibit_ids_json` text DEFAULT '[]' NOT NULL,
  `status` text DEFAULT 'OPEN' NOT NULL,
  `created_at` integer NOT NULL,
  CONSTRAINT `challenges_basis_check` CHECK (`basis` IN ('EVIDENCE', 'HYPOTHESIS')),
  CONSTRAINT `challenges_severity_check` CHECK (`severity` IN ('CRITICAL', 'HIGH', 'MEDIUM')),
  CONSTRAINT `challenges_status_check` CHECK (`status` IN ('OPEN', 'ADDRESSED', 'CONFIRMED_FATAL'))
);
CREATE INDEX `challenges_case_id_idx` ON `challenges` (`case_id`);

CREATE TABLE `evaluations` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `panel_role` text NOT NULL,
  `model_id` text NOT NULL,
  `verdict` text NOT NULL,
  `scores_json` text NOT NULL,
  `kill_criteria_json` text NOT NULL,
  `evidence_ledger_json` text NOT NULL,
  `summary` text NOT NULL,
  `openui_spec` text NOT NULL,
  `created_at` integer NOT NULL,
  CONSTRAINT `evaluations_panel_role_check` CHECK (`panel_role` IN ('INTAKE_TRIAGE', 'DISTRIBUTION_RED_TEAM', 'MONETIZATION_RED_TEAM', 'MOAT_RED_TEAM')),
  CONSTRAINT `evaluations_verdict_check` CHECK (`verdict` IN ('VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE'))
);
CREATE INDEX `evaluations_case_role_idx` ON `evaluations` (`case_id`, `panel_role`, `created_at`);

CREATE TABLE `comments` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `parent_id` text,
  `author_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `body_json` text NOT NULL,
  `body_text` text NOT NULL,
  `hidden_at` integer,
  `deleted_at` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
CREATE INDEX `comments_case_created_idx` ON `comments` (`case_id`, `created_at`);

CREATE TABLE `precedents` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `author_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `name` text NOT NULL,
  `repo_url` text,
  `live_url` text,
  `outcome` text NOT NULL,
  `summary` text NOT NULL,
  `created_at` integer NOT NULL,
  CONSTRAINT `precedents_outcome_check` CHECK (`outcome` IN ('SHIPPED_ACTIVE', 'SHIPPED_PIVOTED', 'SHUTDOWN_CONFIRMED_KILL', 'IN_PROGRESS'))
);
CREATE INDEX `precedents_case_id_idx` ON `precedents` (`case_id`);

CREATE TABLE `case_votes` (
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `value` integer NOT NULL,
  `created_at` integer NOT NULL,
  PRIMARY KEY (`case_id`, `user_id`),
  CONSTRAINT `case_votes_value_check` CHECK (`value` IN (-1, 1))
);

CREATE TABLE `reputation_events` (
  `id` text PRIMARY KEY NOT NULL,
  `user_id` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `delta` integer NOT NULL,
  `reason` text NOT NULL,
  `ref_id` text,
  `created_at` integer NOT NULL
);
CREATE INDEX `reputation_events_user_idx` ON `reputation_events` (`user_id`, `created_at`);

-- Full-text search index for cases (prevents full-table LIKE scans)
CREATE VIRTUAL TABLE `cases_fts` USING fts5(
  `title`,
  `one_liner`,
  `target_persona`,
  `body_text`,
  `category`,
  content='cases',
  content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE TRIGGER `cases_ai` AFTER INSERT ON `cases` BEGIN
  INSERT INTO `cases_fts` (`rowid`, `title`, `one_liner`, `target_persona`, `body_text`, `category`)
  VALUES (new.`rowid`, new.`title`, new.`one_liner`, new.`target_persona`, new.`body_text`, new.`category`);
END;

CREATE TRIGGER `cases_ad` AFTER DELETE ON `cases` BEGIN
  INSERT INTO `cases_fts` (`cases_fts`, `rowid`, `title`, `one_liner`, `target_persona`, `body_text`, `category`)
  VALUES ('delete', old.`rowid`, old.`title`, old.`one_liner`, old.`target_persona`, old.`body_text`, old.`category`);
END;

CREATE TRIGGER `cases_au` AFTER UPDATE OF `title`, `one_liner`, `target_persona`, `body_text`, `category` ON `cases` BEGIN
  INSERT INTO `cases_fts` (`cases_fts`, `rowid`, `title`, `one_liner`, `target_persona`, `body_text`, `category`)
  VALUES ('delete', old.`rowid`, old.`title`, old.`one_liner`, old.`target_persona`, old.`body_text`, old.`category`);
  INSERT INTO `cases_fts` (`rowid`, `title`, `one_liner`, `target_persona`, `body_text`, `category`)
  VALUES (new.`rowid`, new.`title`, new.`one_liner`, new.`target_persona`, new.`body_text`, new.`category`);
END;
