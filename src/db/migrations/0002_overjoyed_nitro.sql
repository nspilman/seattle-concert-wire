CREATE TABLE `pipeline_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`run_id` text NOT NULL,
	`started_at` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`source_count` integer NOT NULL,
	`total_events` integer NOT NULL,
	`total_created` integer NOT NULL,
	`total_updated` integer NOT NULL,
	`total_linked` integer NOT NULL,
	`total_skipped` integer NOT NULL,
	`total_errors` integer NOT NULL,
	`from_phase` text DEFAULT 'fetch' NOT NULL,
	`artifact_dir` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pipeline_runs_run_id_unique` ON `pipeline_runs` (`run_id`);--> statement-breakpoint
CREATE TABLE `source_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`pipeline_run_id` integer NOT NULL,
	`source_name` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`event_count` integer NOT NULL,
	`created` integer NOT NULL,
	`updated` integer NOT NULL,
	`linked` integer NOT NULL,
	`skipped` integer NOT NULL,
	`errors` integer NOT NULL,
	`fetch_ms` integer,
	`parse_ms` integer,
	`normalize_ms` integer,
	`artist_match_ms` integer,
	`venue_match_ms` integer,
	`store_ms` integer,
	`fetch_bytes` integer,
	`error` text,
	FOREIGN KEY (`pipeline_run_id`) REFERENCES `pipeline_runs`(`id`) ON UPDATE no action ON DELETE no action
);
