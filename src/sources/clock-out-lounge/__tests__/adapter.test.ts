import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClockOutLoungeAdapter } from "../adapter";
import type { FetchResult } from "../../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "events.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://www.clockoutlounge.com/events/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Clock-Out Lounge adapter", () => {
  const adapter = createClockOutLoungeAdapter();

  describe("metadata", () => {
    it("has the correct name", () => {
      expect(adapter.name).toBe("clock-out-lounge");
    });

    it("has priority 7 (venue-direct)", () => {
      expect(adapter.priority).toBe(7);
    });

    it("has a scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });
  });

  describe("parse()", () => {
    it("extracts all events from LD+JSON", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events).toHaveLength(6);
    });

    it("extracts event names", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].name).toBe(
        "Raised By TV Events Presents: Schitt's Creek Trivia Night"
      );
      expect(events[2].name).toBe("The Dusty 45s with Whiskey River");
    });

    it("extracts start dates", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].startDate).toBe("2026-03-24T19:00:00-07:00");
      expect(events[4].startDate).toBe("2026-04-12T19:30:00-07:00");
    });

    it("extracts optional fields when present", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      // First event has all fields
      expect(events[0].image).toContain("schitts-creek-trivia.jpg");
      expect(events[0].url).toContain("schitts-creek-trivia-night");
      expect(events[0].description).toBeTruthy();
      expect(events[0].offers?.price).toBe("10.27");
    });

    it("handles events with minimal fields", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      // Last event (Bare Bones Boogie) has minimal fields
      const minimal = events[5];
      expect(minimal.name).toBe("Bare Bones Boogie");
      expect(minimal.startDate).toBe("2026-04-18T21:00:00-07:00");
      expect(minimal.image).toBeUndefined();
      expect(minimal.description).toBeUndefined();
      expect(minimal.offers).toBeUndefined();
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://www.clockoutlounge.com/events/",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Clock-Out Lounge adapter expects HTML FetchResult, got "json"'
      );
    });

    it("returns empty array when no LD+JSON is present", () => {
      const html = "<html><body><p>No events</p></body></html>";
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("skips LD+JSON blocks that are not Event type", () => {
      const html = `
        <html><head>
        <script type="application/ld+json">
          {"@type": "WebSite", "name": "Clock-Out Lounge"}
        </script>
        </head><body></body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("handles malformed JSON gracefully", () => {
      const html = `
        <html><head>
        <script type="application/ld+json">
          { this is not valid json }
        </script>
        </head><body></body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });
  });

  describe("normalize()", () => {
    it("normalizes all parsed events", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized).toHaveLength(6);
    });

    it("sets correct source metadata", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      const first = normalized[0];
      expect(first.sourceName).toBe("clock-out-lounge");
      expect(first.sourceId).toMatch(/^clock-out-lounge:/);
    });

    it("extracts event date in YYYY-MM-DD format", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventDate).toBe("2026-03-24");
      expect(normalized[4].eventDate).toBe("2026-04-12");
    });

    it("preserves ISO start time", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].startTime).toBe("2026-03-24T19:00:00-07:00");
    });

    it("sets venue info with defaults", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].venue).toEqual({
        name: "Clock-Out Lounge",
        city: "Seattle",
        address: "4864 Beacon Ave S",
      });
    });

    it("extracts artists from title with 'with' pattern", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "The Dusty 45s with Whiskey River"
      const dusty = normalized[2];
      expect(dusty.artists).toEqual(["The Dusty 45s", "Whiskey River"]);
    });

    it("extracts artists from comma-separated titles", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Moon Palace, Ghost Funk Orchestra, Sextile"
      const moonPalace = normalized[4];
      expect(moonPalace.artists).toEqual([
        "Moon Palace",
        "Ghost Funk Orchestra",
        "Sextile",
      ]);
    });

    it("strips 'Presents:' prefix from artist extraction", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Raised By TV Events Presents: Schitt's Creek Trivia Night"
      const trivia = normalized[0];
      expect(trivia.artists).toEqual(["Schitt's Creek Trivia Night"]);
    });

    it("uses full title as artist when no splitting is needed", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Karaoke Night" - single artist/title
      const karaoke = normalized[3];
      expect(karaoke.artists).toEqual(["Karaoke Night"]);
    });

    it("generates source ID from URL slug", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].sourceId).toBe(
        "clock-out-lounge:schitts-creek-trivia-night"
      );
    });

    it("generates source ID from title when URL has no slug", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // The "Bare Bones Boogie" event has no URL, so slug comes from title+date
      const bareBonesIdx = normalized.findIndex(
        (e) => e.title === "Bare Bones Boogie"
      );
      expect(normalized[bareBonesIdx].sourceId).toBe(
        "clock-out-lounge:bare-bones-boogie-2026-04-18"
      );
    });

    it("strips HTML from descriptions", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].description).not.toContain("<p>");
      expect(normalized[0].description).toContain("Schitt");
    });

    it("sets imageUrl when present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].imageUrl).toContain("schitts-creek-trivia.jpg");
      // Minimal event has no image
      const minimal = normalized[5];
      expect(minimal.imageUrl).toBeUndefined();
    });

    it("sets eventUrl when present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventUrl).toContain("schitts-creek-trivia-night");
      // Minimal event has no URL
      const minimal = normalized[5];
      expect(minimal.eventUrl).toBeUndefined();
    });
  });

  describe("custom config", () => {
    it("allows overriding adapter name", () => {
      const custom = createClockOutLoungeAdapter({
        name: "custom-clock-out",
        priority: 3,
        url: "https://example.com/events/",
        city: "Portland",
        address: "123 Main St",
      });
      expect(custom.name).toBe("custom-clock-out");
      expect(custom.priority).toBe(3);
    });
  });
});
