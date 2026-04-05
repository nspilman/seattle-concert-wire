import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createSongkickAdapter } from "../adapter";
import type { FetchResult } from "../../types";

const adapter = createSongkickAdapter();

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "fixtures", name), "utf-8");
}

function htmlFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://www.songkick.com/metro-areas/2846-us-seattle",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Songkick adapter", () => {
  describe("parse()", () => {
    it("should extract MusicEvent items from LD+JSON", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(2);
    });

    it("should correctly parse event fields", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));

      expect(events[0].name).toBe("Fleet Foxes at The Crocodile");
      expect(events[0].startDate).toBe("2026-04-15T20:00:00-07:00");
      expect(events[0].location.name).toBe("The Crocodile");
      expect(events[0].performer).toHaveLength(2);
      expect(events[0].performer[0].name).toBe("Fleet Foxes");
      expect(events[0].performer[1].name).toBe("Beach House");
      expect(events[0].url).toBe(
        "https://www.songkick.com/concerts/12345-fleet-foxes"
      );
    });

    it("should skip non-MusicEvent LD+JSON blocks", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));
      // The WebPage LD+JSON block should be skipped
      const names = events.map((e) => e.name);
      expect(names).not.toContain("Seattle concerts");
    });

    it("should throw if FetchResult is not HTML", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Songkick adapter expects HTML FetchResult, got "json"'
      );
    });

    it("should handle empty HTML gracefully", () => {
      const events = adapter.parse(
        htmlFetchResult("<html><body></body></html>")
      );
      expect(events).toHaveLength(0);
    });

    it("should handle malformed LD+JSON gracefully", () => {
      const html = `<html><head>
        <script type="application/ld+json">{ invalid json }</script>
      </head><body></body></html>`;
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(0);
    });
  });

  describe("normalize()", () => {
    it("should map Songkick events to NormalizedEvent", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized).toHaveLength(2);

      const first = normalized[0];
      expect(first.sourceId).toBe(
        "songkick:https://www.songkick.com/concerts/12345-fleet-foxes"
      );
      expect(first.sourceName).toBe("songkick");
      expect(first.title).toBe("Fleet Foxes at The Crocodile");
      expect(first.artists).toEqual(["Fleet Foxes", "Beach House"]);
      expect(first.venue.name).toBe("The Crocodile");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("2505 1st Ave");
      expect(first.venue.latitude).toBeCloseTo(47.6135);
      expect(first.venue.longitude).toBeCloseTo(-122.3467);
      expect(first.eventDate).toBe("2026-04-15");
      expect(first.startTime).toBe("2026-04-15T20:00:00-07:00");
      expect(first.eventUrl).toBe(
        "https://www.songkick.com/concerts/12345-fleet-foxes"
      );
      expect(first.description).toBe("An amazing show");
      expect(first.imageUrl).toBe(
        "https://images.songkick.com/fleet-foxes.jpg"
      );
    });

    it("should handle event without time component in startDate", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      const second = normalized[1];
      expect(second.eventDate).toBe("2026-04-16");
      expect(second.startTime).toBeUndefined();
    });

    it("should handle event with missing optional fields", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      const second = normalized[1];
      expect(second.venue.address).toBeUndefined();
      expect(second.venue.latitude).toBeUndefined();
      expect(second.description).toBeUndefined();
      expect(second.imageUrl).toBeUndefined();
    });

    it("should handle empty performer array", () => {
      const normalized = adapter.normalize([
        {
          "@type": "MusicEvent",
          name: "Mystery Show",
          startDate: "2026-05-01",
          url: "https://songkick.com/concerts/99999",
          location: {
            "@type": "Place",
            name: "Venue",
            address: { addressLocality: "Seattle" },
          },
          performer: [],
        },
      ]);

      expect(normalized[0].artists).toEqual([]);
    });
  });

  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      expect(adapter.name).toBe("songkick");
      expect(adapter.priority).toBe(5);
    });

    it("should have scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });
  });
});
