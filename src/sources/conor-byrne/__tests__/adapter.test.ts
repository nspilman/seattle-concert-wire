import { describe, it, expect } from "vitest";
import { createConorByrneAdapter, extractArtists, parseArtistsFromTitle } from "../adapter";
import type { ConorByrneRawEvent } from "../types";
import type { FetchResult } from "../../types";

// ── Helper to build raw events ──
function makeRawEvent(overrides: Partial<ConorByrneRawEvent> = {}): ConorByrneRawEvent {
  return {
    id: 12345,
    name: "Test Band w/ Opening Act",
    date: "2026-04-15",
    doorTime: "19:00:00",
    startTime: "20:00:00",
    endTime: "23:00:00",
    minimumAge: 21,
    description: "<p>A great show!</p>",
    status: "Tickets",
    ticketsUrl: "https://tickets.venuepilot.com/e/test-event",
    venue: { name: "Conor Byrne Cooperative" },
    artists: [{ id: 1, name: "Test Band" }],
    announceArtists: [
      { name: "Test Band", spotify: "https://open.spotify.com/artist/123", instagram: null },
      { name: "Opening Act", spotify: null, instagram: "https://instagram.com/opening" },
    ],
    announceImages: [
      {
        name: "poster.png",
        versions: { cover: { src: "https://s3.amazonaws.com/files.venuepilot.com/cover.png" } },
      },
    ],
    ...overrides,
  };
}

function makeJsonFetchResult(events: ConorByrneRawEvent[]): FetchResult {
  return {
    kind: "json",
    data: { data: { publicEvents: events } },
    url: "https://www.venuepilot.co/graphql",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

// ── extractArtists ──
describe("extractArtists", () => {
  it("prefers announceArtists when available", () => {
    const event = makeRawEvent({
      announceArtists: [
        { name: "Headliner", spotify: null, instagram: null },
        { name: "Support", spotify: null, instagram: null },
      ],
      artists: [{ id: 1, name: "Different Name" }],
    });
    expect(extractArtists(event)).toEqual(["Headliner", "Support"]);
  });

  it("falls back to artists when announceArtists is empty", () => {
    const event = makeRawEvent({
      announceArtists: [],
      artists: [
        { id: 1, name: "Artist One" },
        { id: 2, name: "Artist Two" },
      ],
    });
    expect(extractArtists(event)).toEqual(["Artist One", "Artist Two"]);
  });

  it("falls back to title parsing when both are empty", () => {
    const event = makeRawEvent({
      name: "Band A w/ Band B",
      announceArtists: [],
      artists: [],
    });
    expect(extractArtists(event)).toEqual(["Band A", "Band B"]);
  });

  it("returns empty for non-artist events when parsing title", () => {
    const event = makeRawEvent({
      name: "Conor Byrne Open Mic! Sign Ups @7:30",
      announceArtists: [],
      artists: [],
    });
    expect(extractArtists(event)).toEqual([]);
  });
});

// ── parseArtistsFromTitle ──
describe("parseArtistsFromTitle", () => {
  it("splits on w/", () => {
    expect(parseArtistsFromTitle("Band A w/ Band B")).toEqual(["Band A", "Band B"]);
  });

  it("splits on comma and ampersand", () => {
    expect(parseArtistsFromTitle("Band A, Band B & Band C")).toEqual([
      "Band A", "Band B", "Band C",
    ]);
  });

  it("strips SOLD OUT prefix", () => {
    expect(parseArtistsFromTitle("SOLD OUT! Great Band")).toEqual(["Great Band"]);
  });

  it("strips Presents prefix", () => {
    expect(parseArtistsFromTitle("KEXP Presents: Cool Band w/ Opener")).toEqual([
      "Cool Band", "Opener",
    ]);
  });

  it("returns empty for open mic events", () => {
    expect(parseArtistsFromTitle("Open Mic Night")).toEqual([]);
  });

  it("returns empty for trivia events", () => {
    expect(parseArtistsFromTitle("Tuesday Trivia")).toEqual([]);
  });

  it("returns empty for song share events", () => {
    expect(parseArtistsFromTitle("Sunday Song Share")).toEqual([]);
  });

  it("returns empty for dance lesson events", () => {
    expect(parseArtistsFromTitle("Irish Dance Lessons with Seattle Irish Dance Company")).toEqual([]);
  });
});

// ── parse ──
describe("parse", () => {
  const adapter = createConorByrneAdapter();

  it("extracts events from valid GraphQL response", () => {
    const events = [makeRawEvent(), makeRawEvent({ id: 99999, name: "Another Show" })];
    const result = adapter.parse(makeJsonFetchResult(events));
    expect(result).toHaveLength(2);
    expect(result[0].id).toBe(12345);
    expect(result[1].name).toBe("Another Show");
  });

  it("returns empty array when publicEvents is missing", () => {
    const result = adapter.parse({
      kind: "json",
      data: { data: {} },
      url: "https://www.venuepilot.co/graphql",
      fetchedAt: new Date(),
    });
    expect(result).toEqual([]);
  });

  it("returns empty array when data is null", () => {
    const result = adapter.parse({
      kind: "json",
      data: { data: null },
      url: "https://www.venuepilot.co/graphql",
      fetchedAt: new Date(),
    });
    expect(result).toEqual([]);
  });

  it("throws on HTML FetchResult", () => {
    expect(() =>
      adapter.parse({
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      })
    ).toThrow("expects JSON");
  });
});

// ── normalize ──
describe("normalize", () => {
  const adapter = createConorByrneAdapter();

  it("normalizes a standard event", () => {
    const events = adapter.normalize([makeRawEvent()]);
    expect(events).toHaveLength(1);

    const e = events[0];
    expect(e.sourceId).toBe("conor-byrne:12345");
    expect(e.sourceName).toBe("conor-byrne");
    expect(e.title).toBe("Test Band w/ Opening Act");
    expect(e.artists).toEqual(["Test Band", "Opening Act"]);
    expect(e.venue.name).toBe("Conor Byrne Cooperative");
    expect(e.venue.city).toBe("Seattle");
    expect(e.eventDate).toBe("2026-04-15");
    expect(e.startTime).toBe("2026-04-15T20:00:00");
    expect(e.eventUrl).toBe("https://tickets.venuepilot.com/e/test-event");
    expect(e.description).toBe("A great show!");
    expect(e.imageUrl).toBe("https://s3.amazonaws.com/files.venuepilot.com/cover.png");
  });

  it("strips HTML from description", () => {
    const events = adapter.normalize([
      makeRawEvent({ description: "<p>Hello <strong>world</strong></p>" }),
    ]);
    expect(events[0].description).toBe("Hello world");
  });

  it("handles null description", () => {
    const events = adapter.normalize([makeRawEvent({ description: null })]);
    expect(events[0].description).toBeUndefined();
  });

  it("handles null startTime", () => {
    const events = adapter.normalize([makeRawEvent({ startTime: null })]);
    expect(events[0].startTime).toBeUndefined();
  });

  it("handles null ticketsUrl", () => {
    const events = adapter.normalize([makeRawEvent({ ticketsUrl: null })]);
    expect(events[0].eventUrl).toBeUndefined();
  });

  it("handles missing images", () => {
    const events = adapter.normalize([makeRawEvent({ announceImages: [] })]);
    expect(events[0].imageUrl).toBeUndefined();
  });

  it("handles null venue — falls back to default", () => {
    const events = adapter.normalize([makeRawEvent({ venue: null })]);
    expect(events[0].venue.name).toBe("Conor Byrne Cooperative");
  });

  it("skips events with no date", () => {
    const events = adapter.normalize([makeRawEvent({ date: "" })]);
    expect(events).toHaveLength(0);
  });

  it("uses artists field when announceArtists is empty", () => {
    const events = adapter.normalize([
      makeRawEvent({
        announceArtists: [],
        artists: [{ id: 1, name: "Solo Artist" }],
      }),
    ]);
    expect(events[0].artists).toEqual(["Solo Artist"]);
  });

  it("handles free events with no ticket URL", () => {
    const events = adapter.normalize([
      makeRawEvent({ status: "Free", ticketsUrl: null }),
    ]);
    expect(events[0].eventUrl).toBeUndefined();
  });
});

// ── adapter metadata ──
describe("adapter metadata", () => {
  const adapter = createConorByrneAdapter();

  it("has correct name", () => {
    expect(adapter.name).toBe("conor-byrne");
  });

  it("has correct priority", () => {
    expect(adapter.priority).toBe(7);
  });

  it("has API fetch config", () => {
    expect(adapter.fetchConfig.kind).toBe("api");
  });
});
