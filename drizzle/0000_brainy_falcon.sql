CREATE TABLE `cloud_current` (
	`user_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`updated_at` text NOT NULL,
	`mutation_id` text NOT NULL,
	`request_hash` text NOT NULL,
	CONSTRAINT "cloud_current_revision_positive" CHECK("cloud_current"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE `cloud_history` (
	`user_id` text NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`updated_at` text NOT NULL,
	`reason` text NOT NULL,
	PRIMARY KEY(`user_id`, `revision`),
	CONSTRAINT "cloud_history_revision_positive" CHECK("cloud_history"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE `cloud_mutations` (
	`user_id` text NOT NULL,
	`mutation_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`user_id`, `mutation_id`),
	CONSTRAINT "cloud_mutations_revision_positive" CHECK("cloud_mutations"."revision" > 0)
);
