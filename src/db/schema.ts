import { sqliteTable, text, integer, real, primaryKey, index } from "drizzle-orm/sqlite-core";
import { sql, relations } from "drizzle-orm";

// ──── Node Tables ────

export const sources = sqliteTable("sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  priority: integer("priority").notNull(),
  baseUrl: text("base_url"),
  fetchConfigJson: text("fetch_config_json"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const venues = sqliteTable("venues", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  address: text("address"),
  city: text("city").notNull(),
  latitude: real("latitude"),
  longitude: real("longitude"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const artists = sqliteTable("artists", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  imageUrl: text("image_url"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  venueId: integer("venue_id")
    .notNull()
    .references(() => venues.id),
  eventDate: text("event_date").notNull(), // YYYY-MM-DD
  startTime: text("start_time"), // ISO datetime
  eventUrl: text("event_url"),
  description: text("description"),
  imageUrl: text("image_url"),
  /** When this event was first seen by any scraper */
  firstSeenAt: text("first_seen_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  /** When this event was last confirmed by a scraper run */
  lastSeenAt: text("last_seen_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  /** Event lifecycle status */
  status: text("status").notNull().default("active"), // active | cancelled | removed
  createdAt: text("created_at")
    .notNull()
    .default(sql`(datetime('now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(datetime('now'))`),
}, (table) => [
  index("idx_events_event_date").on(table.eventDate),
  index("idx_events_venue_id").on(table.venueId),
  index("idx_events_status").on(table.status),
]);

// ──── Bluesky Post Tracking ────

/** Tracks what has been posted to Bluesky to prevent duplicates */
export const bskyPosts = sqliteTable("bsky_posts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** What kind of post: new_show, todays_shows, cancellation */
  postType: text("post_type").notNull(),
  /** The event ID this post is about (null for digest posts like "today's shows") */
  eventId: integer("event_id").references(() => events.id),
  /** The AT Protocol URI of the post (at://did/app.bsky.feed.post/rkey) */
  postUri: text("post_uri"),
  /** Post content for debugging */
  postText: text("post_text"),
  /** When the post was published */
  postedAt: text("posted_at")
    .notNull()
    .default(sql`(datetime('now'))`),
});

// ──── Edge Tables ────

export const eventArtists = sqliteTable(
  "event_artists",
  {
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id),
    artistId: integer("artist_id")
      .notNull()
      .references(() => artists.id),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.artistId] }),
    index("idx_event_artists_artist_id").on(table.artistId),
  ]
);

export const eventSources = sqliteTable(
  "event_sources",
  {
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id),
    sourceEventId: text("source_event_id").notNull(), // ID within the source system
    scrapedAt: text("scraped_at")
      .notNull()
      .default(sql`(datetime('now'))`),
    rawDataJson: text("raw_data_json"), // Original scraped payload for debugging
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.sourceId] }),
    index("idx_event_sources_event_id").on(table.eventId),
  ]
);

/**
 * Field-level provenance: tracks which source contributed each field value
 * for a given event. When multiple sources report the same event, this table
 * records what each source said for each field and which one "won".
 */
export const eventFieldProvenance = sqliteTable(
  "event_field_provenance",
  {
    eventId: integer("event_id")
      .notNull()
      .references(() => events.id),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id),
    /** Field name on the event: 'title', 'startTime', 'eventUrl', 'description', 'imageUrl' */
    fieldName: text("field_name").notNull(),
    /** The value this source provided for this field */
    value: text("value"),
    /** Whether this source's value is the currently active one on the event */
    isWinner: integer("is_winner", { mode: "boolean" }).notNull().default(false),
    updatedAt: text("updated_at")
      .notNull()
      .default(sql`(datetime('now'))`),
  },
  (table) => [
    primaryKey({ columns: [table.eventId, table.sourceId, table.fieldName] }),
  ]
);

// ──── Pipeline Run History ────

export const pipelineRuns = sqliteTable("pipeline_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  runId: text("run_id").notNull().unique(),
  startedAt: text("started_at").notNull(),
  durationMs: integer("duration_ms").notNull(),
  sourceCount: integer("source_count").notNull(),
  totalEvents: integer("total_events").notNull(),
  totalCreated: integer("total_created").notNull(),
  totalUpdated: integer("total_updated").notNull(),
  totalLinked: integer("total_linked").notNull(),
  totalSkipped: integer("total_skipped").notNull(),
  totalErrors: integer("total_errors").notNull(),
  fromPhase: text("from_phase").notNull().default("fetch"),
  artifactDir: text("artifact_dir"),
});

export const sourceRuns = sqliteTable("source_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  pipelineRunId: integer("pipeline_run_id")
    .notNull()
    .references(() => pipelineRuns.id),
  sourceName: text("source_name").notNull(),
  durationMs: integer("duration_ms").notNull(),
  eventCount: integer("event_count").notNull(),
  created: integer("created").notNull(),
  updated: integer("updated").notNull(),
  linked: integer("linked").notNull(),
  skipped: integer("skipped").notNull(),
  errors: integer("errors").notNull(),
  fetchMs: integer("fetch_ms"),
  parseMs: integer("parse_ms"),
  normalizeMs: integer("normalize_ms"),
  artistMatchMs: integer("artist_match_ms"),
  venueMatchMs: integer("venue_match_ms"),
  storeMs: integer("store_ms"),
  fetchBytes: integer("fetch_bytes"),
  error: text("error"),
  dropped: integer("dropped").default(0),
  warnings: integer("warnings").default(0),
});

// ──── Relations (metadata for query builder / GraphQL) ────

export const venuesRelations = relations(venues, ({ many }) => ({
  events: many(events),
}));

export const artistsRelations = relations(artists, ({ many }) => ({
  eventArtists: many(eventArtists),
}));

export const sourcesRelations = relations(sources, ({ many }) => ({
  eventSources: many(eventSources),
}));

export const eventsRelations = relations(events, ({ one, many }) => ({
  venue: one(venues, {
    fields: [events.venueId],
    references: [venues.id],
  }),
  eventArtists: many(eventArtists),
  eventSources: many(eventSources),
}));

export const eventArtistsRelations = relations(eventArtists, ({ one }) => ({
  event: one(events, {
    fields: [eventArtists.eventId],
    references: [events.id],
  }),
  artist: one(artists, {
    fields: [eventArtists.artistId],
    references: [artists.id],
  }),
}));

export const eventSourcesRelations = relations(eventSources, ({ one }) => ({
  event: one(events, {
    fields: [eventSources.eventId],
    references: [events.id],
  }),
  source: one(sources, {
    fields: [eventSources.sourceId],
    references: [sources.id],
  }),
}));

export const eventFieldProvenanceRelations = relations(
  eventFieldProvenance,
  ({ one }) => ({
    event: one(events, {
      fields: [eventFieldProvenance.eventId],
      references: [events.id],
    }),
    source: one(sources, {
      fields: [eventFieldProvenance.sourceId],
      references: [sources.id],
    }),
  })
);
