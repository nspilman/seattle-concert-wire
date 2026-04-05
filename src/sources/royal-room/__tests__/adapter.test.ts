import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createRoyalRoomAdapter,
  parseDateTimeText,
} from "../adapter";
import type { FetchResult } from "../../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "events.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://theroyalroomseattle.com/events/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Royal Room adapter", () => {
  const adapter = createRoyalRoomAdapter();

  describe("metadata", () => {
    it("has the correct name", () => {
      expect(adapter.name).toBe("royal-room");
    });

    it("has priority 7 (venue-direct)", () => {
      expect(adapter.priority).toBe(7);
    });

    it("has a scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });
  });

  describe("parse()", () => {
    it("extracts all events from HTML", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events).toHaveLength(7);
    });

    it("extracts event titles", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].title).toBe("Jazz Night with The Quartet");
      expect(events[2].title).toBe("The Soul Revue with Mavis Johnson");
    });

    it("extracts date/time text", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].dateTimeText).toBe(
        "Tuesday, March 24, 2026 @ 06:30 PM"
      );
      expect(events[4].dateTimeText).toBe(
        "Sunday, April 12, 2026 @ 04:00 PM"
      );
    });

    it("extracts day and month fields", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].day).toBe("24");
      expect(events[0].month).toBe("Mar");
      expect(events[3].day).toBe("05");
      expect(events[3].month).toBe("Apr");
    });

    it("extracts location text", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].location).toBe("The Royal Room, Seattle");
    });

    it("extracts ticket type", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].ticketType).toBe("Paid");
      expect(events[1].ticketType).toBe("Free");
    });

    it("extracts image URL from data-back attribute", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].imageUrl).toContain("jazz-night.jpg");
    });

    it("extracts event URL", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].eventUrl).toContain(
        "jazz-night-with-the-quartet"
      );
    });

    it("handles events with minimal fields", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      // Event 6 (Community Dance Night) has no image, link, location, or ticket type
      const minimal = events[5];
      expect(minimal.title).toBe("Community Dance Night");
      expect(minimal.imageUrl).toBeUndefined();
      expect(minimal.eventUrl).toBeUndefined();
      expect(minimal.location).toBeUndefined();
      expect(minimal.ticketType).toBeUndefined();
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://theroyalroomseattle.com/events/",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Royal Room adapter expects HTML FetchResult, got "json"'
      );
    });

    it("returns empty array when no event listings are present", () => {
      const html = "<html><body><p>No events</p></body></html>";
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("skips entries without a title", () => {
      const html = `
        <html><body>
        <div class="event_listing">
          <div class="wpem-event-layout-wrapper">
            <div class="wpem-event-infomation">
              <div class="wpem-event-title">
                <h3 class="wpem-heading-text"></h3>
              </div>
              <div class="wpem-event-date-time">
                <span class="wpem-event-date-time-text">Tuesday, March 24, 2026 @ 06:30 PM</span>
              </div>
            </div>
          </div>
        </div>
        </body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });
  });

  describe("parseDateTimeText()", () => {
    it("parses PM time correctly", () => {
      const result = parseDateTimeText(
        "Tuesday, March 24, 2026 @ 06:30 PM"
      );
      expect(result).toEqual({
        eventDate: "2026-03-24",
        startTime: "2026-03-24T18:30:00",
      });
    });

    it("parses AM time correctly", () => {
      const result = parseDateTimeText(
        "Sunday, April 19, 2026 @ 10:30 AM"
      );
      expect(result).toEqual({
        eventDate: "2026-04-19",
        startTime: "2026-04-19T10:30:00",
      });
    });

    it("handles 12:00 PM (noon) correctly", () => {
      const result = parseDateTimeText(
        "Monday, January 05, 2026 @ 12:00 PM"
      );
      expect(result).toEqual({
        eventDate: "2026-01-05",
        startTime: "2026-01-05T12:00:00",
      });
    });

    it("handles 12:00 AM (midnight) correctly", () => {
      const result = parseDateTimeText(
        "Monday, January 05, 2026 @ 12:00 AM"
      );
      expect(result).toEqual({
        eventDate: "2026-01-05",
        startTime: "2026-01-05T00:00:00",
      });
    });

    it("returns null for unparseable text", () => {
      expect(parseDateTimeText("TBD")).toBeNull();
      expect(parseDateTimeText("")).toBeNull();
      expect(parseDateTimeText("Next Friday at 8pm")).toBeNull();
    });
  });

  describe("normalize()", () => {
    it("normalizes all parsed events", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized).toHaveLength(7);
    });

    it("sets correct source metadata", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      const first = normalized[0];
      expect(first.sourceName).toBe("royal-room");
      expect(first.sourceId).toMatch(/^royal-room:/);
    });

    it("extracts event date in YYYY-MM-DD format", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventDate).toBe("2026-03-24");
      expect(normalized[3].eventDate).toBe("2026-04-05");
    });

    it("sets ISO start time", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].startTime).toBe("2026-03-24T18:30:00");
    });

    it("handles AM start times", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // Sunday Jazz Brunch at 10:30 AM
      const brunch = normalized[6];
      expect(brunch.startTime).toBe("2026-04-19T10:30:00");
    });

    it("sets venue info with defaults", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].venue).toEqual({
        name: "The Royal Room",
        city: "Seattle",
        address: "5000 Rainier Ave S, Seattle, WA 98118",
      });
    });

    it("extracts artists from title with 'with' pattern", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Jazz Night with The Quartet"
      const jazz = normalized[0];
      expect(jazz.artists).toEqual(["Jazz Night", "The Quartet"]);
    });

    it("extracts artists from comma-separated titles", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Night Blooms, Crater Lake, The Echoes"
      const triple = normalized[3];
      expect(triple.artists).toEqual([
        "Night Blooms",
        "Crater Lake",
        "The Echoes",
      ]);
    });

    it("strips 'Presents:' prefix from artist extraction", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Rainier Avenue Radio Presents: Blues Jam"
      const presents = normalized[4];
      expect(presents.artists).toEqual(["Blues Jam"]);
    });

    it("uses full title as artist when no splitting is needed", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Open Mic Night" - single title
      const openMic = normalized[1];
      expect(openMic.artists).toEqual(["Open Mic Night"]);
    });

    it("generates source ID from URL slug", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].sourceId).toBe(
        "royal-room:jazz-night-with-the-quartet"
      );
    });

    it("generates source ID from title when no URL is present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Community Dance Night" has no eventUrl
      const community = normalized[5];
      expect(community.sourceId).toBe(
        "royal-room:community-dance-night-2026-04-17"
      );
    });

    it("sets imageUrl when present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].imageUrl).toContain("jazz-night.jpg");
      // Minimal event has no image
      const minimal = normalized[5];
      expect(minimal.imageUrl).toBeUndefined();
    });

    it("sets eventUrl when present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventUrl).toContain(
        "jazz-night-with-the-quartet"
      );
      // Minimal event has no URL
      const minimal = normalized[5];
      expect(minimal.eventUrl).toBeUndefined();
    });

    it("skips events with unparseable date/time", () => {
      const unparseable = [
        {
          title: "Mystery Event",
          dateTimeText: "TBD",
        },
      ];
      const normalized = adapter.normalize(unparseable);
      expect(normalized).toEqual([]);
    });
  });

  describe("custom config", () => {
    it("allows overriding adapter name", () => {
      const custom = createRoyalRoomAdapter({
        name: "custom-royal-room",
        priority: 3,
        url: "https://example.com/events/",
        city: "Portland",
        address: "123 Main St",
      });
      expect(custom.name).toBe("custom-royal-room");
      expect(custom.priority).toBe(3);
    });

    it("uses custom config values in normalized output", () => {
      const custom = createRoyalRoomAdapter({
        name: "custom-royal-room",
        priority: 3,
        url: "https://example.com/events/",
        city: "Portland",
        address: "123 Main St",
      });
      const raw = custom.parse(makeFetchResult(fixtureHtml));
      const normalized = custom.normalize(raw);
      expect(normalized[0].venue.city).toBe("Portland");
      expect(normalized[0].venue.address).toBe("123 Main St");
      expect(normalized[0].sourceName).toBe("custom-royal-room");
    });
  });
});
