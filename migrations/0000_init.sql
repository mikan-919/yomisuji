CREATE TABLE `analyses` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text NOT NULL,
	`version` text NOT NULL,
	`model` text,
	`analysis` text,
	`notes` text,
	`locked_at` integer,
	`created_at` integer NOT NULL,
	`opened_on` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `analyses_opened_on` ON `analyses` (`opened_on`);--> statement-breakpoint
CREATE TABLE `reports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`analysis_id` text NOT NULL,
	`reading` integer NOT NULL,
	`message` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`analysis_id`) REFERENCES `analyses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `reports_analysis_id` ON `reports` (`analysis_id`);--> statement-breakpoint
CREATE TABLE `shares` (
	`id` text PRIMARY KEY NOT NULL,
	`analysis_id` text NOT NULL,
	`key_hash` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`analysis_id`) REFERENCES `analyses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `shares_analysis_id` ON `shares` (`analysis_id`);--> statement-breakpoint
CREATE TABLE `usage` (
	`day` text PRIMARY KEY NOT NULL,
	`analyses` integer DEFAULT 0 NOT NULL,
	`retries` integer DEFAULT 0 NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL,
	`notes` integer DEFAULT 0 NOT NULL,
	`cost` real DEFAULT 0 NOT NULL,
	`stopped` integer DEFAULT false NOT NULL,
	`salt` text
);
--> statement-breakpoint
CREATE TABLE `visitors` (
	`day` text NOT NULL,
	`kind` text NOT NULL,
	`hash` text NOT NULL,
	`count` integer NOT NULL,
	PRIMARY KEY(`day`, `kind`, `hash`)
);
