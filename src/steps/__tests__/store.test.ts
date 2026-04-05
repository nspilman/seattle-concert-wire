import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Database, type DbConnection } from "../../db/client";
import {
  sources,
  venues,
  artists,
  events,
  eventArtists,
  eventSources,
  eventFieldProvenance,
} from "../../db/schema";
import { storeEvents, slugify, normalizeTitleForMatch, titlesMatch } from "../store";
import type { NormalizedEvent } from "../../sources/types";

let conn: DbConnection;
let db: Database;

function makeEvent(overrides: Partial<NormalizedEvent> = {}): NormalizedEvent {
  return {
    sourceId: "test:1",
    sourceName: "test-source",
    title: "Test Event",
    artists: ["Band A"],
    venue: {
      name: "Test Venue",
      city: "Seattle",
      address: "123 Main St",
      latitude: 47.6,
      longitude: -122.3,
    },
    eventDate: "2026-04-15",
    startTime: "2026-04-15T20:00:00",
    eventUrl: "https://example.com/event",
    description: "A great show",
    ...overrides,
  };
}

beforeEach(async () => {
  conn = createDb({ url: ":memory:" });
  db = conn.db;
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
});

afterEach(() => {
  conn.close();
});

describe("slugify", () => {
  it("should convert name to lowercase slug", () => {
    expect(slugify("The Crocodile")).toBe("the-crocodile");
  });

  it("should replace non-alphanumeric chars with hyphens", () => {
    expect(slugify("Café & Bar!")).toBe("caf-bar");
  });

  it("should strip leading/trailing hyphens", () => {
    expect(slugify("--hello--")).toBe("hello");
  });

  it("should throw on empty string", () => {
    expect(() => slugify("")).toThrow("Cannot slugify empty");
  });

  it("should throw on all-special-character input", () => {
    expect(() => slugify("---")).toThrow("Cannot slugify empty");
    expect(() => slugify("!!!")).toThrow("Cannot slugify empty");
  });
});

describe("normalizeTitleForMatch", () => {
  it("strips ' @ Venue' suffix (Songkick pattern)", () => {
    expect(normalizeTitleForMatch("Band of Horses @ The Showbox")).toBe("band of horses");
  });

  it("strips 'An Evening With' prefix", () => {
    expect(normalizeTitleForMatch("An Evening With Band of Horses")).toBe("band of horses");
  });

  it("strips 'An Intimate Evening With' prefix", () => {
    expect(normalizeTitleForMatch("An Intimate Evening With Fleet Foxes")).toBe("fleet foxes");
  });

  it("is case-insensitive", () => {
    expect(normalizeTitleForMatch("FLEET FOXES")).toBe("fleet foxes");
  });

  it("normalizes whitespace", () => {
    expect(normalizeTitleForMatch("  Fleet   Foxes  ")).toBe("fleet foxes");
  });
});

describe("titlesMatch", () => {
  it("matches identical titles", () => {
    expect(titlesMatch("Fleet Foxes", "Fleet Foxes")).toBe(true);
  });

  it("matches after stripping @ suffix", () => {
    expect(titlesMatch("Band of Horses @ The Showbox", "Band of Horses")).toBe(true);
  });

  it("matches Songkick vs AXS title formats", () => {
    expect(titlesMatch("Band of Horses @ The Showbox", "An Evening With Band of Horses")).toBe(true);
  });

  it("matches headliner-only vs multi-artist titles", () => {
    expect(titlesMatch("Drug Church", "Drug Church x White Reaper")).toBe(true);
  });

  it("matches headliner with '/' separator", () => {
    expect(titlesMatch("Machine Girl", "Machine Girl / Vylet Pony")).toBe(true);
  });

  it("matches headliner with '&' separator", () => {
    expect(titlesMatch("Khruangbin", "Khruangbin & Friends")).toBe(true);
  });

  it("does not match completely different titles", () => {
    expect(titlesMatch("Fleet Foxes", "Band of Horses")).toBe(false);
  });

  it("does not match short accidental prefix", () => {
    expect(titlesMatch("The", "The Wonder Years")).toBe(false);
  });
});

describe("storeEvents", () => {
  it("should create new events and return created count", async () => {
    const result = await storeEvents(
      db,
      [
        makeEvent({ sourceId: "test:1", title: "Show 1" }),
        makeEvent({
          sourceId: "test:2",
          title: "Show 2",
          eventDate: "2026-04-16",
        }),
      ],
      5
    );

    expect(result.created).toBe(2);
    expect(result.updated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.linked).toBe(0);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(2);
  });

  it("should create venue and artist records", async () => {
    await storeEvents(
      db,
      [makeEvent({ artists: ["Band A", "Band B"] })],
      5
    );

    const allVenues = await db.select().from(venues);
    expect(allVenues).toHaveLength(1);
    expect(allVenues[0].name).toBe("Test Venue");
    expect(allVenues[0].slug).toBe("test-venue");

    const allArtists = await db.select().from(artists);
    expect(allArtists).toHaveLength(2);
    const names = allArtists.map((a) => a.name).sort();
    expect(names).toEqual(["Band A", "Band B"]);
  });

  it("should reuse existing venue by slug", async () => {
    await storeEvents(db, [makeEvent({ sourceId: "test:1" })], 5);
    await storeEvents(
      db,
      [
        makeEvent({
          sourceId: "test:2",
          sourceName: "other-source",
          eventDate: "2026-04-16",
        }),
      ],
      3
    );

    const allVenues = await db.select().from(venues);
    expect(allVenues).toHaveLength(1); // Same venue reused
  });

  it("should skip when same sourceId from same source is ingested twice", async () => {
    const event = makeEvent({ sourceId: "songkick:abc123", sourceName: "songkick" });
    const first = await storeEvents(db, [event], 5);
    expect(first.created).toBe(1);

    const second = await storeEvents(db, [event], 5);
    expect(second.skipped).toBe(1);
    expect(second.created).toBe(0);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(1);
  });

  it("should allow two different events at the same venue on the same date", async () => {
    const result = await storeEvents(
      db,
      [
        makeEvent({
          sourceId: "test:matinee",
          title: "Matinee Show",
          startTime: "2026-04-15T14:00:00",
        }),
        makeEvent({
          sourceId: "test:evening",
          title: "Evening Show",
          startTime: "2026-04-15T20:00:00",
        }),
      ],
      5
    );

    expect(result.created).toBe(2);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(2);
    const titles = allEvents.map((e) => e.title).sort();
    expect(titles).toEqual(["Evening Show", "Matinee Show"]);
  });

  it("should link event to source with provenance", async () => {
    await storeEvents(db, [makeEvent()], 5);

    const provenance = await db.select().from(eventSources);
    expect(provenance).toHaveLength(1);
    expect(provenance[0].sourceEventId).toBe("test:1");
    expect(provenance[0].rawDataJson).toBeTruthy();

    const rawData = JSON.parse(provenance[0].rawDataJson!);
    expect(rawData.title).toBe("Test Event");
  });

  it("should link event to multiple artists", async () => {
    await storeEvents(
      db,
      [makeEvent({ artists: ["Band A", "Band B", "Band C"] })],
      5
    );

    const links = await db.select().from(eventArtists);
    expect(links).toHaveLength(3);
  });

  it("should update event and add provenance when higher-priority source reports same event", async () => {
    // Lower priority source first
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "low-priority",
          sourceId: "low:1",
          title: "Fleet Foxes at Neumos",
          description: "Original description",
        }),
      ],
      3
    );

    // Higher priority source reports the same event (same title, venue, date)
    const result = await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "high-priority",
          sourceId: "high:1",
          title: "Fleet Foxes at Neumos",
          description: "Better description",
        }),
      ],
      8
    );

    expect(result.updated).toBe(1);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(1);
    expect(allEvents[0].description).toBe("Better description");

    // Both sources should have provenance records
    const provenance = await db.select().from(eventSources);
    expect(provenance).toHaveLength(2);
  });

  it("should add provenance but not update data when lower-priority source arrives later", async () => {
    // Higher priority first
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "high-priority",
          sourceId: "high:1",
          title: "Fleet Foxes at Neumos",
          description: "Best description",
        }),
      ],
      8
    );

    // Lower priority later — same title so it matches
    const result = await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "low-priority",
          sourceId: "low:1",
          title: "Fleet Foxes at Neumos",
          description: "Worse description",
        }),
      ],
      3
    );

    expect(result.linked).toBe(1);
    expect(result.updated).toBe(0);

    const allEvents = await db.select().from(events);
    expect(allEvents[0].description).toBe("Best description"); // Unchanged

    // Provenance from both sources should exist
    const provenance = await db.select().from(eventSources);
    expect(provenance).toHaveLength(2);
    const sourceEventIds = provenance.map((p) => p.sourceEventId).sort();
    expect(sourceEventIds).toEqual(["high:1", "low:1"]);
  });

  it("should create source record in sources table", async () => {
    await storeEvents(db, [makeEvent({ sourceName: "songkick" })], 5);

    const allSources = await db.select().from(sources);
    expect(allSources).toHaveLength(1);
    expect(allSources[0].name).toBe("songkick");
    expect(allSources[0].priority).toBe(5);
  });

  it("should count errors when event storage fails (e.g., empty venue name)", async () => {
    const result = await storeEvents(
      db,
      [makeEvent({ venue: { name: "---", city: "Seattle" } })],
      5
    );

    expect(result.errors).toBe(1);
    expect(result.created).toBe(0);
  });
});

describe("field-level provenance", () => {
  it("should record provenance for all non-null fields on new event", async () => {
    await storeEvents(
      db,
      [
        makeEvent({
          sourceId: "sk:1",
          sourceName: "songkick",
          title: "Fleet Foxes",
          description: "A great show",
          imageUrl: "https://img.com/fleet.jpg",
          startTime: "2026-04-15T20:00:00",
          eventUrl: "https://songkick.com/event/1",
        }),
      ],
      5
    );

    const prov = await db.select().from(eventFieldProvenance);
    expect(prov.length).toBe(5); // title, description, imageUrl, startTime, eventUrl

    // All should be winners (first/only source)
    expect(prov.every((p) => p.isWinner)).toBe(true);

    const fields = prov.map((p) => p.fieldName).sort();
    expect(fields).toEqual([
      "description",
      "eventUrl",
      "imageUrl",
      "startTime",
      "title",
    ]);
  });

  it("should not record provenance for undefined fields", async () => {
    await storeEvents(
      db,
      [
        makeEvent({
          sourceId: "sk:1",
          sourceName: "songkick",
          description: undefined,
          imageUrl: undefined,
          startTime: undefined,
          eventUrl: undefined,
        }),
      ],
      5
    );

    const prov = await db.select().from(eventFieldProvenance);
    // Only 'title' should have provenance (it's always present)
    expect(prov.length).toBe(1);
    expect(prov[0].fieldName).toBe("title");
  });

  it("should track both sources when they report the same event", async () => {
    // Source A (lower priority) creates the event
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "songkick",
          sourceId: "sk:1",
          title: "Fleet Foxes",
          description: "From Songkick",
          imageUrl: "https://img.com/sk.jpg",
        }),
      ],
      5
    );

    // Source B (higher priority) reports the same event
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "showbox",
          sourceId: "showbox:1",
          title: "Fleet Foxes",
          description: "From Showbox",
          imageUrl: "https://img.com/showbox.jpg",
        }),
      ],
      8
    );

    const prov = await db.select().from(eventFieldProvenance);

    // Each source should have provenance for its fields
    // Group by field
    const byField = new Map<string, typeof prov>();
    for (const p of prov) {
      const arr = byField.get(p.fieldName) ?? [];
      arr.push(p);
      byField.set(p.fieldName, arr);
    }

    // Description should have two entries
    const descProv = byField.get("description")!;
    expect(descProv.length).toBe(2);

    // The higher-priority source should be the winner
    const winner = descProv.find((p) => p.isWinner);
    expect(winner).toBeDefined();
    expect(winner!.value).toBe("From Showbox");

    const nonWinner = descProv.find((p) => !p.isWinner);
    expect(nonWinner).toBeDefined();
    expect(nonWinner!.value).toBe("From Songkick");
  });

  it("should keep higher-priority source as winner when lower-priority arrives later", async () => {
    // Source A (higher priority) first
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "showbox",
          sourceId: "showbox:1",
          title: "Fleet Foxes",
          description: "From Showbox",
        }),
      ],
      8
    );

    // Source B (lower priority) later
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "songkick",
          sourceId: "sk:1",
          title: "Fleet Foxes",
          description: "From Songkick",
        }),
      ],
      5
    );

    const descProv = (await db.select().from(eventFieldProvenance)).filter(
      (p) => p.fieldName === "description"
    );

    expect(descProv.length).toBe(2);

    const winner = descProv.find((p) => p.isWinner);
    expect(winner!.value).toBe("From Showbox"); // Higher priority stays winner
  });

  it("should show side-by-side values from different sources", async () => {
    // Songkick has description but no image
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "songkick",
          sourceId: "sk:1",
          title: "Fleet Foxes",
          description: "A beautiful show with Robin Pecknold",
          imageUrl: undefined,
        }),
      ],
      5
    );

    // Showbox has image but different description
    await storeEvents(
      db,
      [
        makeEvent({
          sourceName: "showbox",
          sourceId: "showbox:1",
          title: "Fleet Foxes",
          description: "Doors at 7pm",
          imageUrl: "https://showbox.com/fleet.jpg",
        }),
      ],
      8
    );

    const prov = await db.select().from(eventFieldProvenance);

    // imageUrl: only showbox contributed
    const imgProv = prov.filter((p) => p.fieldName === "imageUrl");
    expect(imgProv.length).toBe(1);
    expect(imgProv[0].isWinner).toBe(true);
    expect(imgProv[0].value).toBe("https://showbox.com/fleet.jpg");

    // description: both contributed, showbox wins
    const descProv = prov.filter((p) => p.fieldName === "description");
    expect(descProv.length).toBe(2);
  });
});
