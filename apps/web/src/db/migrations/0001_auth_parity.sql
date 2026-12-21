-- Better Auth 1.7.31 & @better-auth/api-key 1.7.31 schema parity migration
-- Matches `apikey.configId` index metadata and Better Auth database rate-limit table.

CREATE INDEX `apikey_config_id_idx` ON `apikey` (`config_id`);

CREATE TABLE `rate_limit` (
  `id` text PRIMARY KEY NOT NULL,
  `key` text NOT NULL UNIQUE,
  `count` integer NOT NULL,
  `last_request` integer NOT NULL
);
