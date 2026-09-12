CREATE TABLE `sync_documents` (
	`user_id` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`state` text NOT NULL,
	`last_transaction` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sync_receipts` (
	`user_id` text NOT NULL,
	`operation_id` text NOT NULL,
	`outcome` text NOT NULL,
	PRIMARY KEY(`user_id`, `operation_id`)
);
