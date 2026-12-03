CREATE TABLE `account_mutation_protocols` (
	`account_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`legacy_key` text NOT NULL,
	`mapping_version` text NOT NULL,
	`account_request_hash` text NOT NULL,
	`legacy_request_hash` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`account_id`, `mutation_id`),
	FOREIGN KEY (`account_id`,`mutation_id`) REFERENCES `account_mutations`(`account_id`,`mutation_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_mutation_protocols_mapping" CHECK("account_mutation_protocols"."mapping_version" = 'account-legacy-v1'),
	CONSTRAINT "account_mutation_protocols_revision" CHECK("account_mutation_protocols"."revision" > 0),
	CONSTRAINT "account_mutation_protocols_account_hash" CHECK(length("account_mutation_protocols"."account_request_hash") = 64 AND "account_mutation_protocols"."account_request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "account_mutation_protocols_legacy_hash" CHECK(length("account_mutation_protocols"."legacy_request_hash") = 64 AND "account_mutation_protocols"."legacy_request_hash" NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "account_mutation_protocols_date" CHECK(julianday("account_mutation_protocols"."updated_at") IS NOT NULL),
	CONSTRAINT "account_mutation_protocols_key" CHECK(json_valid("account_mutation_protocols"."legacy_key") AND length("account_mutation_protocols"."legacy_key") > 0)
);
--> statement-breakpoint
-- Drizzle emitted a table rebuild selecting a source column that does not yet exist.
-- Preserve all ledger rows and FKs with SQLite/D1's additive column operation.
ALTER TABLE `migration_ledger` ADD COLUMN `data_generation` integer NOT NULL DEFAULT 0
  CONSTRAINT `migration_ledger_generation` CHECK (`data_generation` >= 0 AND `data_generation` <= 9007199254740991);
