CREATE TABLE `account_current` (
	`account_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`updated_at` text NOT NULL,
	`mutation_id` text NOT NULL,
	`request_hash` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_current_revision_positive" CHECK("account_current"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE `account_history` (
	`account_id` text NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`updated_at` text NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`account_id`, `revision`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_history_revision_positive" CHECK("account_history"."revision" > 0),
	CONSTRAINT "account_history_reason" CHECK("account_history"."reason" IN ('save', 'migration', 'import', 'restore'))
);
--> statement-breakpoint
CREATE TABLE `account_mutations` (
	`account_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	`hash_version` text DEFAULT 'account-v1' NOT NULL,
	PRIMARY KEY(`account_id`, `mutation_id`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_mutations_revision_positive" CHECK("account_mutations"."revision" > 0),
	CONSTRAINT "account_mutations_hash_version" CHECK("account_mutations"."hash_version" IN ('legacy-user-v1', 'account-v1'))
);
--> statement-breakpoint
CREATE TABLE `accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`status` text NOT NULL,
	`locale` text NOT NULL,
	`currency` text NOT NULL,
	`timezone` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "accounts_status" CHECK("accounts"."status" IN ('active', 'suspended', 'deletion_pending'))
);
--> statement-breakpoint
CREATE TABLE `auth_identities` (
	`id` text PRIMARY KEY NOT NULL,
	`account_id` text NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`email_verified` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "auth_identities_verified" CHECK("auth_identities"."email_verified" IN (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_identities_provider_subject` ON `auth_identities` (`provider`,`subject`);--> statement-breakpoint
CREATE INDEX `auth_identities_account` ON `auth_identities` (`account_id`);--> statement-breakpoint
CREATE TABLE `migration_ledger` (
	`migration_name` text NOT NULL,
	`legacy_key` text NOT NULL,
	`account_id` text NOT NULL,
	`state` text NOT NULL,
	`run_id` text NOT NULL,
	`manifest` text,
	`source_hash` text,
	`target_hash` text,
	`updated_at` text NOT NULL,
	`rollback_audit` text,
	`shadow_state` text DEFAULT 'consistent' NOT NULL,
	PRIMARY KEY(`migration_name`, `legacy_key`),
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "migration_ledger_shadow" CHECK("migration_ledger"."shadow_state" IN ('consistent', 'unverified')),
	CONSTRAINT "migration_ledger_state" CHECK("migration_ledger"."state" IN ('preparing', 'verified', 'rolling_back', 'rolled_back'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `migration_ledger_account` ON `migration_ledger` (`account_id`,`migration_name`);--> statement-breakpoint
CREATE TABLE `rate_limit_buckets` (
	`bucket_key` text PRIMARY KEY NOT NULL,
	`hits` integer NOT NULL,
	`expires_at` integer NOT NULL,
	CONSTRAINT "rate_limit_buckets_hits" CHECK("rate_limit_buckets"."hits" > 0),
	CONSTRAINT "rate_limit_buckets_expiry_positive" CHECK("rate_limit_buckets"."expires_at" > 0)
);
--> statement-breakpoint
CREATE INDEX `rate_limit_buckets_expiry` ON `rate_limit_buckets` (`expires_at`);