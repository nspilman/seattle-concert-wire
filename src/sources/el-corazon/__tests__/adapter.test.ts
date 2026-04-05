import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElCorazonAdapter, EL_CORAZON_CONFIG } from "../adapter";
import type { FetchResult } from "../../types";
import type { ElCorazonRawEvent } from "../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "calendar.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://www.elcorazonseattle.com/calendar",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("El Corazon adapter", () => {
  const adapter = createElCorazonAdapter();

  describe("metadata", () => {
    it("has correct name and priority", () => {
      expect(adapter.name).toBe("el-corazon");
      expect(adapter.priority).toBe(7);
    });

    it("has scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
      expect((adapter.fetchConfig as any).url).toBe(
        "https://www.elcorazonseattle.com/calendar"
      );
    });
  });

  describe("parse()", () => {
    let events: ElCorazonRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("extracts the correct number of events (skips empty title and empty date)", () => {
      // 7 items in fixture, but event 5 has empty title and event 6 has empty date
      expect(events).toHaveLength(5);
    });

    it("parses title correctly", () => {
      expect(events[0].title).toBe("I See Stars");
      expect(events[1].title).toBe("Local Punk Showcase");
    });

    it("parses start and end dates", () => {
      expect(events[0].startDate).toBe("April 15, 2026");
      expect(events[0].endDate).toBe("April 15, 2026");
    });

    it("parses doors and show times", () => {
      expect(events[0].doorsTime).toBe("7:00 pm");
      expect(events[0].showTime).toBe("8:00 pm");
    });

    it("parses venue name", () => {
      expect(events[0].venueName).toBe("El Corazon");
      expect(events[1].venueName).toBe("The Funhouse");
    });

    it("parses headliners and supports", () => {
      expect(events[0].headliners).toBe("I See Stars");
      expect(events[0].supports).toBe("Windrunner, Aether");
    });

    it("parses empty supports as empty string", () => {
      expect(events[1].supports).toBe("");
    });

    it("parses detail URL", () => {
      expect(events[0].detailUrl).toBe("/shows/i-see-stars-april-2026");
    });

    it("parses image URL", () => {
      expect(events[0].imageUrl).toBe(
        "https://uploads-ssl.webflow.com/images/i-see-stars.jpg"
      );
    });

    it("handles missing image gracefully", () => {
      // Event 4 (index 3 after skips) — "Open Mic Night" has no image
      const openMic = events.find((e) => e.title === "Open Mic Night");
      expect(openMic?.imageUrl).toBeUndefined();
    });

    it("handles missing show time", () => {
      const openMic = events.find((e) => e.title === "Open Mic Night");
      expect(openMic?.showTime).toBe("");
      expect(openMic?.doorsTime).toBe("5:00 pm");
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'El Corazon adapter expects HTML FetchResult, got "json"'
      );
    });

    it("parses slash-separated supports", () => {
      const jay = events.find((e) => e.title === "Jay Electronica");
      expect(jay?.supports).toBe("DJ Nobody / MC Somebody");
    });

    it("parses comma-separated multiple supports", () => {
      const metalachi = events.find((e) => e.title === "Metalachi");
      expect(metalachi?.supports).toBe(
        "Los Punkeros, Banda Loca, Steel Fury"
      );
    });
  });

  describe("normalize()", () => {
    let events: ElCorazonRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("normalizes all parseable events", () => {
      const normalized = adapter.normalize(events);
      expect(normalized).toHaveLength(5);
    });

    it("sets correct sourceId from detail URL slug", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceId).toBe(
        "el-corazon:i-see-stars-april-2026"
      );
    });

    it("sets sourceName", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceName).toBe("el-corazon");
    });

    it("formats eventDate as ISO date string", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].eventDate).toBe("2026-04-15");
    });

    it("combines date and show time into startTime ISO string", () => {
      const normalized = adapter.normalize(events);
      // "April 15, 2026" + "8:00 pm" — exact UTC offset depends on local TZ
      expect(normalized[0].startTime).toBeDefined();
      // Verify it's a valid ISO datetime
      const dt = new Date(normalized[0].startTime!);
      expect(dt.getTime()).not.toBeNaN();
      // The underlying local date/time should be April 15 at 8pm
      // We constructed it from local time, so verify via local accessors
      const localDt = new Date("April 15, 2026 8:00 pm");
      expect(dt.getTime()).toBe(localDt.getTime());
    });

    it("falls back to doors time when show time is empty", () => {
      const normalized = adapter.normalize(events);
      const openMic = normalized.find((e) => e.title === "Open Mic Night");
      expect(openMic?.startTime).toBeDefined();
      const dt = new Date(openMic!.startTime!);
      expect(dt.getTime()).not.toBeNaN();
      // Falls back to doors time: "May 10, 2026 5:00 pm"
      const localDt = new Date("May 10, 2026 5:00 pm");
      expect(dt.getTime()).toBe(localDt.getTime());
    });

    it("builds full event URL from detail path", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].eventUrl).toBe(
        "https://www.elcorazonseattle.com/shows/i-see-stars-april-2026"
      );
    });

    it("sets venue name and city", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].venue).toEqual({
        name: "El Corazon",
        city: "Seattle",
      });
      expect(normalized[1].venue).toEqual({
        name: "The Funhouse",
        city: "Seattle",
      });
    });

    it("builds artist list from headliners and supports", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].artists).toEqual([
        "I See Stars",
        "Windrunner",
        "Aether",
      ]);
    });

    it("splits slash-separated supports into individual artists", () => {
      const normalized = adapter.normalize(events);
      const jay = normalized.find((e) => e.title === "Jay Electronica");
      expect(jay?.artists).toEqual([
        "Jay Electronica",
        "DJ Nobody",
        "MC Somebody",
      ]);
    });

    it("splits comma-separated supports into individual artists", () => {
      const normalized = adapter.normalize(events);
      const metalachi = normalized.find((e) => e.title === "Metalachi");
      expect(metalachi?.artists).toEqual([
        "Metalachi",
        "Los Punkeros",
        "Banda Loca",
        "Steel Fury",
      ]);
    });

    it("uses title as fallback artist when headliners is empty", () => {
      // Create a raw event with empty headliners
      const rawEvents: ElCorazonRawEvent[] = [
        {
          title: "Mystery Show",
          startDate: "July 1, 2026",
          endDate: "July 1, 2026",
          doorsTime: "7:00 pm",
          showTime: "8:00 pm",
          venueName: "El Corazon",
          headliners: "",
          supports: "",
          detailUrl: "/shows/mystery-show",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].artists).toEqual(["Mystery Show"]);
    });

    it("sets imageUrl when present", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].imageUrl).toBe(
        "https://uploads-ssl.webflow.com/images/i-see-stars.jpg"
      );
    });

    it("leaves imageUrl undefined when not present", () => {
      const normalized = adapter.normalize(events);
      const openMic = normalized.find((e) => e.title === "Open Mic Night");
      expect(openMic?.imageUrl).toBeUndefined();
    });

    it("skips events with unparseable dates", () => {
      const rawEvents: ElCorazonRawEvent[] = [
        {
          title: "Bad Date Event",
          startDate: "not-a-date",
          endDate: "not-a-date",
          doorsTime: "7:00 pm",
          showTime: "8:00 pm",
          venueName: "El Corazon",
          headliners: "Bad Date Event",
          supports: "",
          detailUrl: "/shows/bad-date",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized).toHaveLength(0);
    });

    it("defaults venue name to El Corazon when empty", () => {
      const rawEvents: ElCorazonRawEvent[] = [
        {
          title: "No Venue Event",
          startDate: "July 5, 2026",
          endDate: "July 5, 2026",
          doorsTime: "7:00 pm",
          showTime: "8:00 pm",
          venueName: "",
          headliners: "No Venue Event",
          supports: "",
          detailUrl: "/shows/no-venue",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].venue.name).toBe("El Corazon");
    });
  });

  describe("custom config", () => {
    it("accepts custom configuration", () => {
      const custom = createElCorazonAdapter({
        name: "custom-el-corazon",
        priority: 5,
        url: "https://example.com/calendar",
        city: "Portland",
      });
      expect(custom.name).toBe("custom-el-corazon");
      expect(custom.priority).toBe(5);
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
