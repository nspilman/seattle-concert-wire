/**
 * Event diff engine — detects new shows, cancellations, and today's events.
 *
 * Runs after the pipeline to determine what changed since the last run,
 * powering Bluesky post generation.
 */
import { sql, eq, and, gte, lte, lt } from "drizzle-orm";
import type { Database } from "../db/client";
import { events, venues, artists, eventArtists, bskyPosts } from "../db/schema";
import { createLogger } from "../utils/logger";

const logger = createLogger("diff");

// ──── Types ────

export interface EventWithDetails {
  id: number;
  title: string;
  eventDate: string;
  startTime: string | null;
  eventUrl: string | null;
  imageUrl: string | null;
  venueName: string;
  venueSlug: string;
  artistNames: string[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  status: string;
}

export interface DiffResult {
  /** Events first seen in this pipeline run (never posted about) */
  newlyAnnounced: EventWithDetails[];
  /** Events happening today that haven't had a "today" post */
  todaysShows: EventWithDetails[];
  /** Future events not seen in the latest run (potential cancellations) */
  potentiallyCancelled: EventWithDetails[];
}

// ──── Helpers ────

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

async function enrichEvents(
  db: Database,
  rows: Array<{ id: number; title: string; eventDate: string; startTime: string | null; eventUrl: string | null; imageUrl: string | null; venueName: string; venueSlug: string; firstSeenAt: string | null; lastSeenAt: string | null; status: string }>
): Promise<EventWithDetails[]> {
  const enriched: EventWithDetails[] = [];
  for (const row of rows) {
    const artistRows = await db
      .select({ name: artists.name })
      .from(eventArtists)
      .innerJoin(artists, eq(eventArtists.artistId, artists.id))
      .where(eq(eventArtists.eventId, row.id));

    enriched.push({
      ...row,
      artistNames: artistRows.map((a) => a.name),
    });
  }
  return enriched;
}

// ──── Core Diff Functions ────

/**
 * Find events first seen within the last N minutes that haven't been
 * posted about yet (post_type = 'new_show').
 */
export async function findNewlyAnnounced(
  db: Database,
  sinceMinutes = 120
): Promise<EventWithDetails[]> {
  const cutoff = new Date(Date.now() - sinceMinutes * 60 * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);

  const today = todayStr();

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      eventDate: events.eventDate,
      startTime: events.startTime,
      eventUrl: events.eventUrl,
      imageUrl: events.imageUrl,
      venueName: venues.name,
      venueSlug: venues.slug,
      firstSeenAt: events.firstSeenAt,
      lastSeenAt: events.lastSeenAt,
      status: events.status,
    })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        gte(events.firstSeenAt, cutoff),
        gte(events.eventDate, today),
        eq(events.status, "active")
      )
    );

  // Filter out events already posted about
  const alreadyPosted = new Set<number>();
  if (rows.length > 0) {
    const posted = await db
      .select({ eventId: bskyPosts.eventId })
      .from(bskyPosts)
      .where(eq(bskyPosts.postType, "new_show"));
    for (const p of posted) {
      if (p.eventId) alreadyPosted.add(p.eventId);
    }
  }

  const unposted = rows.filter((r) => !alreadyPosted.has(r.id));
  logger.info({ total: rows.length, unposted: unposted.length, sinceMinutes }, "Found newly announced events");
  return enrichEvents(db, unposted);
}

/**
 * Find events happening today that haven't had a "todays_shows" digest post today.
 */
export async function findTodaysShows(db: Database): Promise<EventWithDetails[]> {
  const today = todayStr();

  // Check if we've already posted today's digest
  const existingDigest = await db
    .select({ id: bskyPosts.id })
    .from(bskyPosts)
    .where(
      and(
        eq(bskyPosts.postType, "todays_shows"),
        gte(bskyPosts.postedAt, today)
      )
    );

  if (existingDigest.length > 0) {
    logger.info("Today's shows digest already posted");
    return [];
  }

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      eventDate: events.eventDate,
      startTime: events.startTime,
      eventUrl: events.eventUrl,
      imageUrl: events.imageUrl,
      venueName: venues.name,
      venueSlug: venues.slug,
      firstSeenAt: events.firstSeenAt,
      lastSeenAt: events.lastSeenAt,
      status: events.status,
    })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        eq(events.eventDate, today),
        eq(events.status, "active")
      )
    );

  logger.info({ count: rows.length, date: today }, "Found today's shows");
  return enrichEvents(db, rows);
}

/**
 * Find future events that weren't seen in the latest pipeline run.
 * These are potential cancellations — the event existed before but
 * the source no longer lists it.
 *
 * An event is "potentially cancelled" if:
 * - Its event_date is in the future
 * - Its last_seen_at is older than the cutoff (default: 48 hours)
 * - It's still marked "active"
 * - It hasn't been posted about as a cancellation yet
 */
export async function findPotentiallyCancelled(
  db: Database,
  staleHours = 48
): Promise<EventWithDetails[]> {
  const cutoff = new Date(Date.now() - staleHours * 60 * 60 * 1000)
    .toISOString()
    .replace("T", " ")
    .slice(0, 19);
  const today = todayStr();

  const rows = await db
    .select({
      id: events.id,
      title: events.title,
      eventDate: events.eventDate,
      startTime: events.startTime,
      eventUrl: events.eventUrl,
      imageUrl: events.imageUrl,
      venueName: venues.name,
      venueSlug: venues.slug,
      firstSeenAt: events.firstSeenAt,
      lastSeenAt: events.lastSeenAt,
      status: events.status,
    })
    .from(events)
    .innerJoin(venues, eq(events.venueId, venues.id))
    .where(
      and(
        gte(events.eventDate, today),
        lt(events.lastSeenAt, cutoff),
        eq(events.status, "active")
      )
    );

  // Filter out already-posted cancellations
  const alreadyPosted = new Set<number>();
  if (rows.length > 0) {
    const posted = await db
      .select({ eventId: bskyPosts.eventId })
      .from(bskyPosts)
      .where(eq(bskyPosts.postType, "cancellation"));
    for (const p of posted) {
      if (p.eventId) alreadyPosted.add(p.eventId);
    }
  }

  const unposted = rows.filter((r) => !alreadyPosted.has(r.id));
  logger.info({ total: rows.length, unposted: unposted.length, staleHours }, "Found potentially cancelled events");
  return enrichEvents(db, unposted);
}

/**
 * Run the full diff — returns new shows, today's shows, and cancellations.
 */
export async function computeDiff(db: Database): Promise<DiffResult> {
  const [newlyAnnounced, todaysShows, potentiallyCancelled] = await Promise.all([
    findNewlyAnnounced(db),
    findTodaysShows(db),
    findPotentiallyCancelled(db),
  ]);

  logger.info(
    {
      newlyAnnounced: newlyAnnounced.length,
      todaysShows: todaysShows.length,
      potentiallyCancelled: potentiallyCancelled.length,
    },
    "Diff complete"
  );

  return { newlyAnnounced, todaysShows, potentiallyCancelled };
}
