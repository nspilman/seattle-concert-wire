import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createStgPresentsAdapter,
  STG_PRESENTS_CONFIG,
} from "../adapter";
import type { FetchResult } from "../../types";
import type { StgRawEvent } from "../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "calendar.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://stgpresents.org/calendar",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("STG Presents adapter", () => {
  const adapter = createStgPresentsAdapter();

  describe("metadata", () => {
    it("has correct name and priority", () => {
      expect(adapter.name).toBe("stg-presents");
      expect(adapter.priority).toBe(6);
    });

    it("has scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
      expect((adapter.fetchConfig as any).url).toBe(
        "https://stgpresents.org/calendar"
      );
    });
  });

  describe("parse()", () => {
    let events: StgRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("extracts 5 unique events (skips duplicate, WebPage type, and empty description)", () => {
      // 5 unique LD+JSON Event blocks with titles, 1 duplicate (deduped), 1 WebPage, 1 empty desc
      expect(events).toHaveLength(5);
    });

    it("extracts title from LD+JSON description h1 tag", () => {
      expect(events[0].title).toBe("Alvin Ailey American Dance Theater");
      expect(events[1].title).toBe("Kristin Key");
    });

    it("handles HTML entities in title", () => {
      // Beethoven's has &#8217; entity
      expect(events[2].title).toBe("Seattle Symphony: Beethoven's 9th");
    });

    it("parses startDate from LD+JSON", () => {
      expect(events[0].startDate).toBe("2026-03-22");
      expect(events[2].startDate).toBe("2026-04-05");
    });

    it("parses venue name from location", () => {
      expect(events[0].venueName).toBe("The Paramount Theatre");
      expect(events[1].venueName).toBe("The Neptune Theatre");
      expect(events[2].venueName).toBe("The Moore Theatre");
      expect(events[3].venueName).toBe("Kerry Hall");
    });

    it("parses venue address from location", () => {
      expect(events[0].venueAddress).toBe("911 Pine St, Seattle, WA 98101");
      expect(events[1].venueAddress).toBe("1303 Northeast 45th Street, Seattle, WA 98105");
    });

    it("parses event URL from offers", () => {
      expect(events[0].eventUrl).toBe("https://www.stgpresents.org/events/alvin-ailey/");
      expect(events[1].eventUrl).toBe("https://www.stgpresents.org/events/kristin-key/");
    });

    it("extracts time from adjacent article HTML", () => {
      expect(events[0].startTime).toBe("7:30 PM");
      expect(events[1].startTime).toBe("8:00 PM");
    });

    it("handles missing time gracefully", () => {
      // Kerry Hall event has empty time span
      expect(events[3].startTime).toBeUndefined();
    });

    it("deduplicates events with same URL + date", () => {
      // There are 2 Kristin Key entries with same URL + date
      const kristinEvents = events.filter((e) => e.title === "Kristin Key");
      expect(kristinEvents).toHaveLength(1);
    });

    it("skips non-Event LD+JSON types", () => {
      // WebPage type should not appear
      const titles = events.map((e) => e.title);
      expect(titles).not.toContain("STG Calendar");
    });

    it("skips events with empty description (no title)", () => {
      // The empty description event has no extractable title
      expect(events).toHaveLength(5);
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'STG Presents adapter expects HTML FetchResult, got "json"'
      );
    });

    it("handles LD+JSON with newlines in values (malformed JSON)", () => {
      // The fixture has newlines in the image field — should still parse
      expect(events.length).toBeGreaterThan(0);
    });
  });

  describe("normalize()", () => {
    let events: StgRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("normalizes all parsed events", () => {
      const normalized = adapter.normalize(events);
      expect(normalized).toHaveLength(5);
    });

    it("sets sourceName", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceName).toBe("stg-presents");
    });

    it("sets eventDate as YYYY-MM-DD", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].eventDate).toBe("2026-03-22");
      expect(normalized[2].eventDate).toBe("2026-04-05");
    });

    it("sets venue with city and address", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].venue).toEqual({
        name: "The Paramount Theatre",
        city: "Seattle",
        address: "911 Pine St, Seattle, WA 98101",
      });
    });

    it("builds startTime ISO from date + time", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].startTime).toBeDefined();
      const dt = new Date(normalized[0].startTime!);
      expect(dt.getTime()).not.toBeNaN();
    });

    it("leaves startTime undefined when no time", () => {
      const normalized = adapter.normalize(events);
      // Kerry Hall event at index 3
      expect(normalized[3].startTime).toBeUndefined();
    });

    it("extracts sourceId from event URL slug", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceId).toBe("stg-presents:alvin-ailey");
    });

    it("extracts artists from title", () => {
      const normalized = adapter.normalize(events);
      // Simple title
      expect(normalized[1].artists).toEqual(["Kristin Key"]);
    });

    it("strips 'An Evening with' prefix from artists", () => {
      const normalized = adapter.normalize(events);
      // "An Evening with Band of Horses"
      expect(normalized[4].artists).toEqual(["Band of Horses"]);
    });

    it("includes description", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].description).toContain("Alvin Ailey");
    });

    it("defaults venue name to STG Presents when empty", () => {
      const rawEvents: StgRawEvent[] = [
        {
          title: "No Venue Event",
          startDate: "2026-07-05",
          venueName: "",
          eventUrl: "https://stgpresents.org/events/no-venue",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].venue.name).toBe("STG Presents");
    });

    it("generates fallback sourceId from title and date when URL is empty", () => {
      const rawEvents: StgRawEvent[] = [
        {
          title: "No URL Show",
          startDate: "2026-08-01",
          venueName: "The Moore Theatre",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].sourceId).toBe(
        "stg-presents:no-url-show-2026-08-01"
      );
    });

    it("skips events with invalid date format", () => {
      const rawEvents: StgRawEvent[] = [
        {
          title: "Bad Date",
          startDate: "not-a-date",
          venueName: "The Paramount Theatre",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized).toHaveLength(0);
    });
  });

  describe("custom config", () => {
    it("accepts custom configuration", () => {
      const custom = createStgPresentsAdapter({
        name: "custom-stg",
        priority: 3,
        url: "https://example.com/calendar",
        city: "Portland",
      });
      expect(custom.name).toBe("custom-stg");
      expect(custom.priority).toBe(3);
    });
  });

  describe("parse() with empty HTML", () => {
    it("returns empty array for page with no events", () => {
      const emptyHtml = "<html><body><p>No events</p></body></html>";
      const events = adapter.parse(makeFetchResult(emptyHtml));
      expect(events).toEqual([]);
    });
  });
});
