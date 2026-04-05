import { describe, it, expect } from "vitest";
import { createRabbitBoxAdapter, extractArtists } from "../adapter";
import type { RabbitBoxRawEvent } from "../types";
import type { FetchResult } from "../../types";

const adapter = createRabbitBoxAdapter();

function jsonFetchResult(data: unknown): FetchResult {
  return {
    kind: "json",
    data,
    url: "https://www.therabbitboxseattle.com/events?format=json",
    fetchedAt: new Date("2026-03-23T12:00:00Z"),
  };
}

function makeRawEvent(overrides: Partial<RabbitBoxRawEvent> = {}): RabbitBoxRawEvent {
  return {
    id: "event-001",
    title: "Cool Band + Another Band",
    startDate: 1711843200000, // 2024-03-31T00:00:00Z
    endDate: 1711854000000,
    fullUrl: "/events/cool-band-another-band",
    body: "<p>A great show with <strong>amazing</strong> music.</p>",
    assetUrl: "https://images.squarespace-cdn.com/content/image.jpg",
    ...overrides,
  };
}

describe("Rabbit Box adapter", () => {
  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      expect(adapter.name).toBe("rabbit-box");
      expect(adapter.priority).toBe(7);
    });

    it("should have API fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("api");
    });
  });

  describe("parse()", () => {
    it("should extract events from Squarespace items array", () => {
      const data = { items: [makeRawEvent(), makeRawEvent({ id: "event-002" })] };
      const events = adapter.parse(jsonFetchResult(data));
      expect(events).toHaveLength(2);
    });

    it("should return empty array when items is missing", () => {
      const events = adapter.parse(jsonFetchResult({}));
      expect(events).toHaveLength(0);
    });

    it("should return empty array when items is empty", () => {
      const events = adapter.parse(jsonFetchResult({ items: [] }));
      expect(events).toHaveLength(0);
    });

    it("should throw if FetchResult is not JSON", () => {
      const htmlResult: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(htmlResult)).toThrow(
        'Rabbit Box adapter expects JSON FetchResult, got "html"'
      );
    });
  });

  describe("normalize()", () => {
    it("should map Rabbit Box events to NormalizedEvent", () => {
      const raw = [makeRawEvent()];
      const normalized = adapter.normalize(raw);

      expect(normalized).toHaveLength(1);
      const event = normalized[0];
      expect(event.sourceId).toBe("rabbit-box:cool-band-another-band");
      expect(event.sourceName).toBe("rabbit-box");
      expect(event.title).toBe("Cool Band + Another Band");
      expect(event.artists).toEqual(["Cool Band", "Another Band"]);
      expect(event.venue.name).toBe("The Rabbit Box");
      expect(event.venue.city).toBe("Seattle");
      expect(event.venue.address).toBe("1425 10th Ave, Seattle, WA 98122");
      expect(event.eventDate).toBe("2024-03-31");
      expect(event.startTime).toBe("2024-03-31T00:00:00.000Z");
      expect(event.eventUrl).toBe(
        "https://www.therabbitboxseattle.com/events/cool-band-another-band"
      );
      expect(event.description).toBe("A great show with amazing music.");
      expect(event.imageUrl).toBe(
        "https://images.squarespace-cdn.com/content/image.jpg"
      );
    });

    it("should use location addressTitle when available", () => {
      const raw = [
        makeRawEvent({
          location: { addressTitle: "Custom Venue Name" },
        }),
      ];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].venue.name).toBe("Custom Venue Name");
    });

    it("should fall back to default venue name when location is missing", () => {
      const raw = [makeRawEvent({ location: undefined })];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].venue.name).toBe("The Rabbit Box");
    });

    it("should strip HTML from body description", () => {
      const raw = [
        makeRawEvent({
          body: "<div><h2>Show Info</h2><p>Doors at 7pm</p></div>",
        }),
      ];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].description).toBe("Show InfoDoors at 7pm");
    });

    it("should handle missing body", () => {
      const raw = [makeRawEvent({ body: undefined })];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].description).toBeUndefined();
    });

    it("should handle missing assetUrl", () => {
      const raw = [makeRawEvent({ assetUrl: undefined })];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].imageUrl).toBeUndefined();
    });

    it("should skip events without startDate", () => {
      const raw = [makeRawEvent({ startDate: 0 })];
      const normalized = adapter.normalize(raw);
      // startDate of 0 is falsy, should be skipped
      expect(normalized).toHaveLength(0);
    });

    it("should extract slug from fullUrl for sourceId", () => {
      const raw = [
        makeRawEvent({ fullUrl: "/events/my-awesome-show-2024" }),
      ];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].sourceId).toBe("rabbit-box:my-awesome-show-2024");
    });

    it("should construct full event URL from fullUrl", () => {
      const raw = [makeRawEvent({ fullUrl: "/events/test-show" })];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventUrl).toBe(
        "https://www.therabbitboxseattle.com/events/test-show"
      );
    });

    it("should convert epoch ms to ISO date and datetime", () => {
      // 2024-07-15T20:00:00Z = 1721073600000
      const epochMs = 1721073600000;
      const raw = [makeRawEvent({ startDate: epochMs })];
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventDate).toBe("2024-07-15");
      expect(normalized[0].startTime).toBe("2024-07-15T20:00:00.000Z");
    });
  });

  describe("extractArtists()", () => {
    it("should split on + separator", () => {
      expect(extractArtists("Band A + Band B")).toEqual(["Band A", "Band B"]);
    });

    it("should split on 'with' separator", () => {
      expect(extractArtists("Band A with Band B")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("should split on 'w/' separator", () => {
      expect(extractArtists("Band A w/ Band B")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("should split on commas", () => {
      expect(extractArtists("Band A, Band B, Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("should handle combined separators", () => {
      expect(extractArtists("Band A + Band B w/ Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("should strip 'presents:' prefix", () => {
      expect(extractArtists("DJ Night Presents: Cool Artist")).toEqual([
        "Cool Artist",
      ]);
    });

    it("should return title as single artist when no separators found", () => {
      expect(extractArtists("Solo Artist")).toEqual(["Solo Artist"]);
    });

    it("should trim whitespace from artist names", () => {
      expect(extractArtists("  Band A  +  Band B  ")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("should handle multiple + and w/ separators", () => {
      expect(extractArtists("A + B + C w/ D")).toEqual(["A", "B", "C", "D"]);
    });
  });
});
