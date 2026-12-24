-- Docket M2 unified trust, exhibit grounding, moderation, and panel runs migration

-- 1. cases incremental columns
ALTER TABLE `cases` ADD COLUMN `dismiss_reason` text;
ALTER TABLE `cases` ADD COLUMN `edited_at` integer;

-- 2. exhibits incremental columns + backfill
ALTER TABLE `exhibits` ADD COLUMN `excerpt_match_status` text DEFAULT 'PENDING' NOT NULL CONSTRAINT `exhibits_excerpt_match_status_check` CHECK (`excerpt_match_status` IN ('PENDING', 'EXACT', 'PARTIAL', 'MISMATCH', 'UNCHECKED'));
ALTER TABLE `exhibits` ADD COLUMN `excerpt_match_score` real;
ALTER TABLE `exhibits` ADD COLUMN `fetched_preview` text;
ALTER TABLE `exhibits` ADD COLUMN `verification_note` text;

UPDATE `exhibits`
SET `excerpt_match_status` = CASE `verification_status`
  WHEN 'VERIFIED' THEN 'EXACT'
  WHEN 'UNVERIFIED' THEN 'UNCHECKED'
  ELSE 'PENDING'
END;

-- 3. exhibit_url_cache incremental column
ALTER TABLE `exhibit_url_cache` ADD COLUMN `fetch_source` text DEFAULT 'fetch' NOT NULL CONSTRAINT `exhibit_url_cache_fetch_source_check` CHECK (`fetch_source` IN ('fetch', 'browser'));

-- 4. precedents incremental columns + backfill
ALTER TABLE `precedents` ADD COLUMN `verification_status` text DEFAULT 'PENDING' NOT NULL CONSTRAINT `precedents_verification_status_check` CHECK (`verification_status` IN ('PENDING', 'VERIFIED', 'REJECTED'));
ALTER TABLE `precedents` ADD COLUMN `verified_by` text REFERENCES `user`(`id`) ON DELETE SET NULL;
ALTER TABLE `precedents` ADD COLUMN `verified_at` integer;

UPDATE `precedents`
SET `verification_status` = 'VERIFIED'
WHERE `verification_status` = 'PENDING';

-- 5. panel_runs table (must be created before evaluations.panel_run_id FK)
CREATE TABLE `panel_runs` (
  `id` text PRIMARY KEY NOT NULL,
  `case_id` text NOT NULL REFERENCES `cases`(`id`) ON DELETE CASCADE,
  `triggered_by` text NOT NULL REFERENCES `user`(`id`) ON DELETE CASCADE,
  `status` text DEFAULT 'QUEUED' NOT NULL,
  `seats_completed` integer DEFAULT 0 NOT NULL,
  `seats_total` integer DEFAULT 4 NOT NULL,
  `evaluation_ids_json` text DEFAULT '[]' NOT NULL,
  `consensus_verdict` text,
  `synthesis_json` text,
  `error_message` text,
  `created_at` integer NOT NULL,
  `completed_at` integer,
  CONSTRAINT `panel_runs_status_check` CHECK (`status` IN ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED')),
  CONSTRAINT `panel_runs_verdict_check` CHECK (`consensus_verdict` IS NULL OR `consensus_verdict` IN ('VIABLE', 'CHALLENGED', 'FATAL_KILL', 'NEEDS_EVIDENCE'))
);

-- 6. evaluations incremental column
ALTER TABLE `evaluations` ADD COLUMN `panel_run_id` text REFERENCES `panel_runs`(`id`) ON DELETE SET NULL;

-- 7. Composite & operational indexes
CREATE INDEX `cases_lifecycle_score_id_idx` ON `cases` (`lifecycle_state`, `score_composite`, `id`);
CREATE INDEX `cases_lifecycle_updated_id_idx` ON `cases` (`lifecycle_state`, `updated_at`, `id`);
CREATE INDEX `cases_author_created_idx` ON `cases` (`author_id`, `created_at`);
CREATE INDEX `exhibits_status_created_idx` ON `exhibits` (`verification_status`, `created_at`);
CREATE INDEX `exhibits_author_created_idx` ON `exhibits` (`author_id`, `created_at`);
CREATE INDEX `challenges_author_created_idx` ON `challenges` (`author_id`, `created_at`);
CREATE INDEX `precedents_status_created_idx` ON `precedents` (`verification_status`, `created_at`);
CREATE INDEX `precedents_author_created_idx` ON `precedents` (`author_id`, `created_at`);
CREATE INDEX `panel_runs_case_created_idx` ON `panel_runs` (`case_id`, `created_at`);
CREATE INDEX `evaluations_panel_run_idx` ON `evaluations` (`panel_run_id`);
CREATE INDEX `rate_limit_buckets_window_idx` ON `rate_limit_buckets` (`window_start`);
CREATE INDEX `reputation_events_lookup_idx` ON `reputation_events` (`user_id`, `reason`, `ref_id`);
