CREATE TABLE `event_field_provenance` (
	`event_id` integer NOT NULL,
	`source_id` integer NOT NULL,
	`field_name` text NOT NULL,
	`value` text,
	`is_winner` integer DEFAULT false NOT NULL,
	`updated_at` text DEFAULT (datetime('now')) NOT NULL,
	PRIMARY KEY(`event_id`, `source_id`, `field_name`),
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action
);
