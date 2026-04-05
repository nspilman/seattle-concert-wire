import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Database, type DbConnection } from "../client";
import {
  sources,
  venues,
  artists,
  events,
  eventArtists,
  eventSources,
} from "../schema";

let conn: DbConnection;
let db: Database;

beforeEach(async () => {
  conn = createDb({ url: ":memory:" });
  db = conn.db;
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
});

afterEach(() => {
  conn.close();
});

describe("sources table", () => {
  it("should insert and retrieve a source", async () => {
    await db.insert(sources).values({
      name: "songkick",
      priority: 5,
      baseUrl: "https://www.songkick.com",
    });

    const result = await db.select().from(sources);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("songkick");
    expect(result[0].priority).toBe(5);
    expect(result[0].id).toBe(1);
  });

  it("should enforce unique name constraint", async () => {
    await db
      .insert(sources)
      .values({ name: "songkick", priority: 5 });
    await expect(
      db.insert(sources).values({ name: "songkick", priority: 3 })
    ).rejects.toThrow();
  });
});

describe("venues table", () => {
  it("should insert and retrieve a venue", async () => {
    await db.insert(venues).values({
      name: "The Crocodile",
      slug: "the-crocodile",
      city: "Seattle",
      address: "2505 1st Ave",
      latitude: 47.6135,
      longitude: -122.3467,
    });

    const result = await db.select().from(venues);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("The Crocodile");
    expect(result[0].latitude).toBeCloseTo(47.6135);
  });

  it("should enforce unique slug constraint", async () => {
    await db
      .insert(venues)
      .values({ name: "The Croc", slug: "the-croc", city: "Seattle" });
    await expect(
      db
        .insert(venues)
        .values({ name: "The Croc 2", slug: "the-croc", city: "Seattle" })
    ).rejects.toThrow();
  });
});

describe("artists table", () => {
  it("should insert and retrieve an artist", async () => {
    await db.insert(artists).values({
      name: "Fleet Foxes",
      slug: "fleet-foxes",
      imageUrl: "https://example.com/ff.jpg",
    });

    const result = await db.select().from(artists);
    expect(result).toHaveLength(1);
    expect(result[0].name).toBe("Fleet Foxes");
    expect(result[0].slug).toBe("fleet-foxes");
  });
});

describe("events table", () => {
  it("should insert an event with a venue FK", async () => {
    const [venue] = await db
      .insert(venues)
      .values({ name: "Neumos", slug: "neumos", city: "Seattle" })
      .returning();

    await db.insert(events).values({
      title: "Fleet Foxes Live",
      venueId: venue.id,
      eventDate: "2026-04-15",
      startTime: "2026-04-15T20:00:00",
      eventUrl: "https://example.com/event",
    });

    const result = await db.select().from(events);
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe("Fleet Foxes Live");
    expect(result[0].venueId).toBe(venue.id);
    expect(result[0].eventDate).toBe("2026-04-15");
  });
});

describe("eventArtists edge table", () => {
  it("should link an event to an artist", async () => {
    const [venue] = await db
      .insert(venues)
      .values({ name: "Neumos", slug: "neumos", city: "Seattle" })
      .returning();
    const [event] = await db
      .insert(events)
      .values({
        title: "Fleet Foxes Live",
        venueId: venue.id,
        eventDate: "2026-04-15",
      })
      .returning();
    const [artist] = await db
      .insert(artists)
      .values({ name: "Fleet Foxes", slug: "fleet-foxes" })
      .returning();

    await db
      .insert(eventArtists)
      .values({ eventId: event.id, artistId: artist.id });

    const result = await db.select().from(eventArtists);
    expect(result).toHaveLength(1);
    expect(result[0].eventId).toBe(event.id);
    expect(result[0].artistId).toBe(artist.id);
  });

  it("should enforce composite primary key (no duplicate links)", async () => {
    const [venue] = await db
      .insert(venues)
      .values({ name: "Neumos", slug: "neumos", city: "Seattle" })
      .returning();
    const [event] = await db
      .insert(events)
      .values({ title: "Show", venueId: venue.id, eventDate: "2026-04-15" })
      .returning();
    const [artist] = await db
      .insert(artists)
      .values({ name: "Band", slug: "band" })
      .returning();

    await db
      .insert(eventArtists)
      .values({ eventId: event.id, artistId: artist.id });
    await expect(
      db
        .insert(eventArtists)
        .values({ eventId: event.id, artistId: artist.id })
    ).rejects.toThrow();
  });
});

describe("eventSources edge table", () => {
  it("should link an event to a source with provenance", async () => {
    const [source] = await db
      .insert(sources)
      .values({ name: "songkick", priority: 5 })
      .returning();
    const [venue] = await db
      .insert(venues)
      .values({ name: "Neumos", slug: "neumos", city: "Seattle" })
      .returning();
    const [event] = await db
      .insert(events)
      .values({ title: "Show", venueId: venue.id, eventDate: "2026-04-15" })
      .returning();

    const rawData = JSON.stringify({ original: "data" });
    await db.insert(eventSources).values({
      eventId: event.id,
      sourceId: source.id,
      sourceEventId: "sk-12345",
      rawDataJson: rawData,
    });

    const result = await db.select().from(eventSources);
    expect(result).toHaveLength(1);
    expect(result[0].sourceEventId).toBe("sk-12345");
    expect(result[0].rawDataJson).toBe(rawData);
    expect(result[0].scrapedAt).toBeTruthy();
  });

  it("should allow an event to have multiple sources", async () => {
    const [sk] = await db
      .insert(sources)
      .values({ name: "songkick", priority: 5 })
      .returning();
    const [bit] = await db
      .insert(sources)
      .values({ name: "bandsintown", priority: 4 })
      .returning();
    const [venue] = await db
      .insert(venues)
      .values({ name: "Neumos", slug: "neumos", city: "Seattle" })
      .returning();
    const [event] = await db
      .insert(events)
      .values({ title: "Show", venueId: venue.id, eventDate: "2026-04-15" })
      .returning();

    await db
      .insert(eventSources)
      .values({ eventId: event.id, sourceId: sk.id, sourceEventId: "sk-1" });
    await db.insert(eventSources).values({
      eventId: event.id,
      sourceId: bit.id,
      sourceEventId: "bit-1",
    });

    const result = await db
      .select()
      .from(eventSources)
      .where(eq(eventSources.eventId, event.id));
    expect(result).toHaveLength(2);
  });
});

describe("upsert behavior", () => {
  it("should update on conflict for sources", async () => {
    await db.insert(sources).values({ name: "songkick", priority: 5 });

    await db
      .insert(sources)
      .values({ name: "songkick", priority: 10 })
      .onConflictDoUpdate({
        target: sources.name,
        set: { priority: 10 },
      });

    const result = await db.select().from(sources);
    expect(result).toHaveLength(1);
    expect(result[0].priority).toBe(10);
  });
});
