import { eq, and, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import {
  sources,
  venues,
  artists,
  events,
  eventArtists,
  eventSources,
  eventFieldProvenance,
} from "../db/schema";
import type { NormalizedEvent } from "../sources/types";
import { canonicalizeArtistName } from "./artist-matcher";
import { canonicalizeVenueName } from "./venue-matcher";
import { createLogger } from "../utils/logger";

const logger = createLogger("store");

export interface StoreResult {
  created: number;
  updated: number;
  skipped: number;
  /** Events where provenance was added but data was not updated (lower-priority source) */
  linked: number;
  errors: number;
}

/**
 * Normalize an event title for dedup matching.
 * Strips common patterns that differ across sources:
 *   - " @ Venue Name" suffixes (Songkick adds these)
 *   - "An Evening With" / "An Intimate Evening With" prefixes
 *   - Case differences
 *   - Leading/trailing whitespace
 */
export function normalizeTitleForMatch(title: string): string {
  let t = title.toLowerCase().trim();
  // Strip " @ anything" suffix (Songkick pattern)
  t = t.replace(/\s*@\s+.+$/, "");
  // Strip common event name prefixes
  t = t.replace(
    /^(an\s+(intimate\s+)?evening\s+with|a\s+night\s+with|live:\s*)\s*/i,
    ""
  );
  // Normalize whitespace
  t = t.replace(/\s+/g, " ").trim();
  return t;
}

/**
 * Check if two titles refer to the same event.
 * Uses normalized comparison + checks if one title is a prefix of another
 * (handles "Drug Church" vs "Drug Church x White Reaper").
 */
export function titlesMatch(a: string, b: string): boolean {
  const na = normalizeTitleForMatch(a);
  const nb = normalizeTitleForMatch(b);

  // Exact match after normalization
  if (na === nb) return true;

  // One is a prefix of the other (headliner match)
  // e.g., "drug church" is prefix of "drug church x white reaper"
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;

  // Prefix match: shorter must be a meaningful prefix (not just 1-2 chars)
  if (shorter.length >= 4 && longer.startsWith(shorter)) {
    // Check that the remaining part starts with a separator
    const remainder = longer.slice(shorter.length).trim();
    if (/^[x\/&,|]/.test(remainder) || remainder.startsWith("w/") || remainder.startsWith("with") || remainder.startsWith("and")) {
      return true;
    }
  }

  return false;
}

/** Fields tracked for provenance — every non-structural field on an event. */
const PROVENANCE_FIELDS = [
  "title",
  "startTime",
  "eventUrl",
  "description",
  "imageUrl",
] as const;

type ProvenanceField = (typeof PROVENANCE_FIELDS)[number];

/**
 * Record field-level provenance for an event.
 * For each non-null field, stores what this source contributed.
 * `isWinner` indicates whether this source's value is the active one on the event.
 */
async function recordFieldProvenance(
  db: Database,
  eventId: number,
  sourceId: number,
  ne: NormalizedEvent,
  isWinner: boolean
): Promise<void> {
  const fieldValues: Record<ProvenanceField, string | undefined> = {
    title: ne.title,
    startTime: ne.startTime,
    eventUrl: ne.eventUrl,
    description: ne.description,
    imageUrl: ne.imageUrl,
  };

  for (const fieldName of PROVENANCE_FIELDS) {
    const value = fieldValues[fieldName];
    if (value === undefined) continue;

    // If this source is the winner, mark all other sources' records for this
    // field as non-winners first
    if (isWinner) {
      await db
        .update(eventFieldProvenance)
        .set({ isWinner: false })
        .where(
          and(
            eq(eventFieldProvenance.eventId, eventId),
            eq(eventFieldProvenance.fieldName, fieldName)
          )
        );
    }

    await db
      .insert(eventFieldProvenance)
      .values({
        eventId,
        sourceId,
        fieldName,
        value,
        isWinner,
      })
      .onConflictDoUpdate({
        target: [
          eventFieldProvenance.eventId,
          eventFieldProvenance.sourceId,
          eventFieldProvenance.fieldName,
        ],
        set: {
          value,
          isWinner,
          updatedAt: sql`(datetime('now'))`,
        },
      });
  }
}

/** Convert a name to a URL-friendly slug. Throws on empty/garbage input. */
export function slugify(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!slug) {
    throw new Error(`Cannot slugify empty or non-alphanumeric name: "${name}"`);
  }
  return slug;
}

/**
 * Ensure a source exists in the DB, returning its ID.
 * Upserts on name conflict.
 */
async function ensureSource(
  db: Database,
  sourceName: string,
  priority: number
): Promise<number> {
  await db
    .insert(sources)
    .values({ name: sourceName, priority })
    .onConflictDoUpdate({
      target: sources.name,
      set: { priority },
    });

  const [source] = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.name, sourceName));

  return source.id;
}

/**
 * Ensure a venue exists in the DB, returning its ID.
 * Matches on slug (derived from name).
 */
async function ensureVenue(
  db: Database,
  venueData: NormalizedEvent["venue"]
): Promise<number> {
  const canonical = canonicalizeVenueName(venueData.name);
  const slug = canonical ? slugify(canonical) : slugify(venueData.name);

  const existing = await db
    .select({ id: venues.id })
    .from(venues)
    .where(eq(venues.slug, slug));

  if (existing.length > 0) {
    return existing[0].id;
  }

  const [venue] = await db
    .insert(venues)
    .values({
      name: venueData.name,
      slug,
      city: venueData.city,
      address: venueData.address,
      latitude: venueData.latitude,
      longitude: venueData.longitude,
    })
    .returning();

  return venue.id;
}

/**
 * Ensure an artist exists in the DB, returning its ID.
 *
 * Uses canonicalized name for matching (handles case, "The" prefix,
 * parenthetical qualifiers, unicode, punctuation differences).
 * Falls back to slug-based matching for canonical names that are
 * too short to canonicalize meaningfully.
 */
async function ensureArtist(
  db: Database,
  artistName: string
): Promise<number> {
  const canonical = canonicalizeArtistName(artistName);
  const slug = canonical
    ? slugify(canonical)
    : slugify(artistName);

  const existing = await db
    .select({ id: artists.id })
    .from(artists)
    .where(eq(artists.slug, slug));

  if (existing.length > 0) {
    return existing[0].id;
  }

  const [artist] = await db
    .insert(artists)
    .values({ name: artistName, slug })
    .returning();

  return artist.id;
}

/**
 * Store an array of NormalizedEvents into the database.
 *
 * - Deduplicates events by (venueSlug + eventDate + title similarity)
 * - Creates venues and artists as needed (get-or-create)
 * - Links events to sources via eventSources edge table
 * - Tracks provenance (rawDataJson on eventSources)
 */
export async function storeEvents(
  db: Database,
  normalizedEvents: NormalizedEvent[],
  sourcePriority: number
): Promise<StoreResult> {
  const result: StoreResult = { created: 0, updated: 0, skipped: 0, linked: 0, errors: 0 };

  // Use raw SQL transaction for atomicity (Drizzle's db.transaction() has issues with libsql in-memory)
  await db.run(sql`BEGIN IMMEDIATE`);
  try {
  for (const ne of normalizedEvents) {
    try {
      // 1. Ensure source exists
      const sourceId = await ensureSource(db, ne.sourceName, sourcePriority);

      // 2. Ensure venue exists
      const venueId = await ensureVenue(db, ne.venue);

      // 3. Check if this exact sourceEventId already exists (true duplicate)
      const existingProvenance = await db
        .select({ eventId: eventSources.eventId })
        .from(eventSources)
        .where(
          and(
            eq(eventSources.sourceId, sourceId),
            eq(eventSources.sourceEventId, ne.sourceId)
          )
        );

      if (existingProvenance.length > 0) {
        // We've already ingested this exact event from this exact source
        result.skipped++;
        continue;
      }

      // 4. Check for matching event at same venue + date + similar title
      //    This catches the same real-world event reported by different sources
      const candidateEvents = await db
        .select()
        .from(events)
        .where(
          and(eq(events.venueId, venueId), eq(events.eventDate, ne.eventDate))
        );

      // Find a candidate with a matching title (fuzzy: strips venue suffixes, prefixes, etc.)
      const matchingEvent = candidateEvents.find((e: any) =>
        titlesMatch(e.title, ne.title)
      );

      let eventId: number;

      if (matchingEvent) {
        eventId = matchingEvent.id;

        // If this source has higher priority, update the event data
        const currentSources = await db
          .select({ priority: sources.priority })
          .from(eventSources)
          .innerJoin(sources, eq(eventSources.sourceId, sources.id))
          .where(eq(eventSources.eventId, eventId));

        const maxExistingPriority = Math.max(
          ...currentSources.map((s: any) => s.priority),
          0
        );

        // Always bump lastSeenAt — this event is still live
        await db
          .update(events)
          .set({ lastSeenAt: sql`(datetime('now'))`, status: "active" })
          .where(eq(events.id, eventId));

        if (sourcePriority > maxExistingPriority) {
          await db
            .update(events)
            .set({
              title: ne.title,
              startTime: ne.startTime,
              eventUrl: ne.eventUrl,
              description: ne.description,
              imageUrl: ne.imageUrl,
              updatedAt: sql`(datetime('now'))`,
            })
            .where(eq(events.id, eventId));

          // This source won — record its fields as winners
          await recordFieldProvenance(db, eventId, sourceId, ne, true);
          result.updated++;
        } else {
          // Lower priority — record what this source contributed but don't overwrite
          await recordFieldProvenance(db, eventId, sourceId, ne, false);
          result.linked++;
        }
      } else {
        // No match — create new event
        const [event] = await db
          .insert(events)
          .values({
            title: ne.title,
            venueId,
            eventDate: ne.eventDate,
            startTime: ne.startTime,
            eventUrl: ne.eventUrl,
            description: ne.description,
            imageUrl: ne.imageUrl,
          })
          .returning();

        eventId = event.id;

        // First source for this event — all its fields are winners
        await recordFieldProvenance(db, eventId, sourceId, ne, true);
        result.created++;
      }

      // 4. Link artists to event
      for (const artistName of ne.artists) {
        const artistId = await ensureArtist(db, artistName);
        await db
          .insert(eventArtists)
          .values({ eventId, artistId })
          .onConflictDoNothing();
      }

      // 5. Link event to source (provenance)
      await db
        .insert(eventSources)
        .values({
          eventId,
          sourceId,
          sourceEventId: ne.sourceId,
          rawDataJson: JSON.stringify(ne),
        })
        .onConflictDoNothing();
    } catch (err) {
      logger.error(
        { event: ne.title, source: ne.sourceName, error: err },
        "Failed to store event"
      );
      result.errors++;
    }
  }
  await db.run(sql`COMMIT`);
  } catch (txErr) {
    await db.run(sql`ROLLBACK`).catch(() => {});
    throw txErr;
  }

  logger.info(result, "Store step complete");
  return result;
}
