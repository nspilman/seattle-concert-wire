import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  createNectarLoungeAdapter,
  NECTAR_LOUNGE_CONFIG,
  parseArtists,
  buildEventDate,
  parseTime,
} from "../adapter";
import type { FetchResult } from "../../types";
import type { NectarRawEvent } from "../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "events.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://nectarlounge.com/events/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Nectar Lounge adapter", () => {
  const adapter = createNectarLoungeAdapter();

  describe("metadata", () => {
    it("has correct name and priority", () => {
      expect(adapter.name).toBe("nectar-lounge");
      expect(adapter.priority).toBe(7);
    });

    it("has scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
      expect((adapter.fetchConfig as any).url).toBe(
        "https://nectarlounge.com/events/"
      );
    });
  });

  describe("parse()", () => {
    let events: NectarRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("extracts the correct number of events (skips empty title and empty date)", () => {
      // 7 items in fixture: events 4 (empty title) and 7 (empty date parts) are skipped
      expect(events).toHaveLength(5);
    });

    it("parses title correctly", () => {
      expect(events[0].title).toBe("Polyrhythmics w/ The Seshen");
      expect(events[1].title).toBe("Soulive, Lettuce, Greyboy Allstars");
    });

    it("parses date parts", () => {
      expect(events[0].month).toBe("APR");
      expect(events[0].day).toBe("10");
      expect(events[0].year).toBe("2026");
    });

    it("parses start time", () => {
      expect(events[0].startTime).toBe("8:00 PM");
      expect(events[1].startTime).toBe("9:00 PM");
    });

    it("parses venue name from both groups", () => {
      expect(events[0].venueName).toBe("Nectar Lounge");
      expect(events[3].venueName).toBe("Hidden Hall");
    });

    it("parses age restriction", () => {
      expect(events[0].ageRestriction).toBe("21+");
    });

    it("handles missing age restriction", () => {
      // Event 6 (index 4): Hidden Hall open decks, no age restriction
      expect(events[4].ageRestriction).toBeUndefined();
    });

    it("parses ticket URL", () => {
      expect(events[0].ticketUrl).toBe(
        "https://www.etix.com/ticket/p/12345/polyrhythmics"
      );
    });

    it("handles missing ticket URL", () => {
      // Event 3 (index 2): Turkuaz, no ticket link
      expect(events[2].ticketUrl).toBeUndefined();
    });

    it("parses event URL from title link href", () => {
      expect(events[0].eventUrl).toBe(
        "https://nectarlounge.com/events/polyrhythmics-apr-2026/"
      );
    });

    it("handles empty start time", () => {
      // Event 6 (index 4): Open Decks Night, empty start time
      expect(events[4].startTime).toBe("");
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Nectar Lounge adapter expects HTML FetchResult, got "json"'
      );
    });

    it("returns empty array for page with no events", () => {
      const emptyHtml = "<html><body><p>No events</p></body></html>";
      const events = adapter.parse(makeFetchResult(emptyHtml));
      expect(events).toEqual([]);
    });
  });

  describe("normalize()", () => {
    let events: NectarRawEvent[];

    beforeEach(() => {
      events = adapter.parse(makeFetchResult(fixtureHtml));
    });

    it("normalizes all parseable events", () => {
      const normalized = adapter.normalize(events);
      expect(normalized).toHaveLength(5);
    });

    it("sets correct sourceId from event URL slug", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceId).toBe(
        "nectar-lounge:polyrhythmics-apr-2026"
      );
    });

    it("sets sourceName", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceName).toBe("nectar-lounge");
    });

    it("formats eventDate as ISO date string", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].eventDate).toBe("2026-04-10");
      expect(normalized[2].eventDate).toBe("2026-05-01");
    });

    it("builds startTime as ISO datetime string", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].startTime).toBe("2026-04-10T20:00:00");
      expect(normalized[1].startTime).toBe("2026-04-15T21:00:00");
    });

    it("leaves startTime undefined when time is empty", () => {
      const normalized = adapter.normalize(events);
      // Open Decks Night has empty start time
      const openDecks = normalized.find((e) => e.title === "Open Decks Night");
      expect(openDecks?.startTime).toBeUndefined();
    });

    it("sets venue name and city per event", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].venue).toEqual({
        name: "Nectar Lounge",
        city: "Seattle",
      });
      expect(normalized[3].venue).toEqual({
        name: "Hidden Hall",
        city: "Seattle",
      });
    });

    it("extracts artists from 'w/' pattern", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].artists).toEqual([
        "Polyrhythmics",
        "The Seshen",
      ]);
    });

    it("extracts artists from 'with' pattern", () => {
      const normalized = adapter.normalize(events);
      const djShadow = normalized.find((e) =>
        e.title.includes("DJ Shadow")
      );
      expect(djShadow?.artists).toEqual(["DJ Shadow", "Cut Chemist"]);
    });

    it("extracts comma-separated artists", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[1].artists).toEqual([
        "Soulive",
        "Lettuce",
        "Greyboy Allstars",
      ]);
    });

    it("uses title as fallback artist for single-name events", () => {
      const normalized = adapter.normalize(events);
      const turkuaz = normalized.find((e) => e.title === "Turkuaz");
      expect(turkuaz?.artists).toEqual(["Turkuaz"]);
    });

    it("sets eventUrl from title link", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].eventUrl).toBe(
        "https://nectarlounge.com/events/polyrhythmics-apr-2026/"
      );
    });

    it("falls back to ticketUrl for eventUrl when no event page link", () => {
      // Create a raw event with no eventUrl but with ticketUrl
      const rawEvents: NectarRawEvent[] = [
        {
          title: "Fallback Show",
          month: "JUN",
          day: "15",
          year: "2026",
          startTime: "8:00 PM",
          venueName: "Nectar Lounge",
          ticketUrl: "https://www.etix.com/ticket/p/99999/fallback",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].eventUrl).toBe(
        "https://www.etix.com/ticket/p/99999/fallback"
      );
    });

    it("sets description from age restriction", () => {
      const normalized = adapter.normalize(events);
      expect(normalized[0].description).toBe("21+");
    });

    it("leaves description undefined when no age restriction", () => {
      const normalized = adapter.normalize(events);
      const openDecks = normalized.find((e) => e.title === "Open Decks Night");
      expect(openDecks?.description).toBeUndefined();
    });

    it("skips events with unparseable dates", () => {
      const rawEvents: NectarRawEvent[] = [
        {
          title: "Bad Date Event",
          month: "XYZ",
          day: "99",
          year: "2026",
          startTime: "8:00 PM",
          venueName: "Nectar Lounge",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized).toHaveLength(0);
    });

    it("defaults venue name to Nectar Lounge when empty", () => {
      const rawEvents: NectarRawEvent[] = [
        {
          title: "No Venue Show",
          month: "JUL",
          day: "5",
          year: "2026",
          startTime: "8:00 PM",
          venueName: "",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].venue.name).toBe("Nectar Lounge");
    });

    it("generates fallback sourceId when no event URL", () => {
      const rawEvents: NectarRawEvent[] = [
        {
          title: "Mystery Show",
          month: "JUL",
          day: "1",
          year: "2026",
          startTime: "9:00 PM",
          venueName: "Nectar Lounge",
        },
      ];
      const normalized = adapter.normalize(rawEvents);
      expect(normalized[0].sourceId).toBe(
        "nectar-lounge:mystery-show-2026-jul-1"
      );
    });
  });

  describe("custom config", () => {
    it("accepts custom configuration", () => {
      const custom = createNectarLoungeAdapter({
        name: "custom-nectar",
        priority: 5,
        url: "https://example.com/events",
        city: "Portland",
      });
      expect(custom.name).toBe("custom-nectar");
      expect(custom.priority).toBe(5);
    });
  });
});

describe("parseArtists()", () => {
  it("splits on 'w/'", () => {
    expect(parseArtists("Band A w/ Band B")).toEqual(["Band A", "Band B"]);
  });

  it("splits on 'with'", () => {
    expect(parseArtists("Band A with Band B")).toEqual(["Band A", "Band B"]);
  });

  it("splits comma-separated artists", () => {
    expect(parseArtists("A, B, C")).toEqual(["A", "B", "C"]);
  });

  it("handles combined patterns", () => {
    expect(parseArtists("A, B w/ C")).toEqual(["A", "B", "C"]);
  });

  it("returns empty array for empty string", () => {
    expect(parseArtists("")).toEqual([]);
  });

  it("returns single artist for simple title", () => {
    expect(parseArtists("Turkuaz")).toEqual(["Turkuaz"]);
  });
});

describe("buildEventDate()", () => {
  it("builds ISO date from parts", () => {
    expect(buildEventDate("APR", "10", "2026")).toBe("2026-04-10");
  });

  it("pads single-digit days", () => {
    expect(buildEventDate("MAY", "1", "2026")).toBe("2026-05-01");
  });

  it("returns null for invalid month", () => {
    expect(buildEventDate("XYZ", "10", "2026")).toBeNull();
  });

  it("returns null for missing parts", () => {
    expect(buildEventDate("", "10", "2026")).toBeNull();
    expect(buildEventDate("APR", "", "2026")).toBeNull();
    expect(buildEventDate("APR", "10", "")).toBeNull();
  });

  it("is case-insensitive for month", () => {
    expect(buildEventDate("apr", "10", "2026")).toBe("2026-04-10");
    expect(buildEventDate("Apr", "10", "2026")).toBe("2026-04-10");
  });
});

describe("parseTime()", () => {
  it("parses PM time", () => {
    expect(parseTime("8:00 PM")).toBe("T20:00:00");
  });

  it("parses AM time", () => {
    expect(parseTime("11:30 AM")).toBe("T11:30:00");
  });

  it("handles 12:00 PM (noon)", () => {
    expect(parseTime("12:00 PM")).toBe("T12:00:00");
  });

  it("handles 12:00 AM (midnight)", () => {
    expect(parseTime("12:00 AM")).toBe("T00:00:00");
  });

  it("returns null for empty string", () => {
    expect(parseTime("")).toBeNull();
  });

  it("returns null for invalid format", () => {
    expect(parseTime("not a time")).toBeNull();
  });
});
