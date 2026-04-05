import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  createGoogleCalendarAdapter,
  SEATTLE_GOOGLE_CALENDAR_VENUES,
  shouldExclude,
  extractArtists,
  stripHtml,
} from "../adapter";
import type { GoogleCalendarVenueConfig } from "../adapter";
import type { FetchResult } from "../../types";
import type { GoogleCalendarApiResponse } from "../types";

// Mock fetchJson to avoid real HTTP calls in tests
vi.mock("../../fetch-helpers", () => ({
  fetchJson: vi.fn(),
}));

const fixture: GoogleCalendarApiResponse = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "sample.json"), "utf-8")
);

const testConfig: GoogleCalendarVenueConfig = {
  name: "gcal-blue-moon-tavern",
  calendarId: "test-calendar-id@group.calendar.google.com",
  apiKey: "test-api-key",
  defaultVenue: "Blue Moon Tavern",
  address: "712 NE 45th St, Seattle, WA 98105",
  city: "Seattle",
  priority: 8,
  excludePatterns: [
    /karaoke/i,
    /open\s+mic/i,
    /art\s*[&+]\s*crafts/i,
    /bingo/i,
  ],
};

function jsonFetchResult(data: unknown): FetchResult {
  return {
    kind: "json",
    data,
    url: "https://clients6.google.com/calendar/v3/calendars/test/events",
    fetchedAt: new Date("2026-04-04T12:00:00Z"),
  };
}

describe("google-calendar adapter", () => {
  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      expect(adapter.name).toBe("gcal-blue-moon-tavern");
      expect(adapter.priority).toBe(8);
    });

    it("should have API fetch config with apiKey auth in query", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      expect(adapter.fetchConfig.kind).toBe("api");
      if (adapter.fetchConfig.kind === "api") {
        expect(adapter.fetchConfig.auth.kind).toBe("apiKey");
        if (adapter.fetchConfig.auth.kind === "apiKey") {
          expect(adapter.fetchConfig.auth.in).toBe("query");
          expect(adapter.fetchConfig.auth.paramName).toBe("key");
        }
      }
    });
  });

  describe("SEATTLE_GOOGLE_CALENDAR_VENUES", () => {
    it("should have Blue Moon Tavern config", () => {
      expect(SEATTLE_GOOGLE_CALENDAR_VENUES).toHaveLength(1);
      expect(SEATTLE_GOOGLE_CALENDAR_VENUES[0].name).toBe(
        "gcal-blue-moon-tavern"
      );
    });

    it("should have correct default venue and address", () => {
      const blueMoon = SEATTLE_GOOGLE_CALENDAR_VENUES[0];
      expect(blueMoon.defaultVenue).toBe("Blue Moon Tavern");
      expect(blueMoon.address).toBe("712 NE 45th St, Seattle, WA 98105");
    });

    it("should have exclude patterns for non-music events", () => {
      const blueMoon = SEATTLE_GOOGLE_CALENDAR_VENUES[0];
      expect(blueMoon.excludePatterns.length).toBeGreaterThan(0);
      expect(blueMoon.excludePatterns.some((p) => p.test("Karaoke Night"))).toBe(
        true
      );
      expect(
        blueMoon.excludePatterns.some((p) => p.test("Open Mic Night"))
      ).toBe(true);
    });
  });

  describe("fetch()", () => {
    beforeEach(() => {
      vi.resetAllMocks();
    });

    it("should call fetchJson with correct URL and params", async () => {
      const { fetchJson } = await import("../../fetch-helpers");
      const mockFetchJson = vi.mocked(fetchJson);

      mockFetchJson.mockResolvedValueOnce(jsonFetchResult(fixture));

      const adapter = createGoogleCalendarAdapter(testConfig);
      await adapter.fetch();

      expect(mockFetchJson).toHaveBeenCalledTimes(1);
      const call = mockFetchJson.mock.calls[0][0];
      expect(call.url).toContain(
        encodeURIComponent("test-calendar-id@group.calendar.google.com")
      );
      expect(call.params).toMatchObject({
        key: "test-api-key",
        singleEvents: "true",
        maxResults: 250,
        orderBy: "startTime",
      });
      // Should have timeMin and timeMax
      expect(call.params?.timeMin).toBeDefined();
      expect(call.params?.timeMax).toBeDefined();
    });

    it("should pass API key as query param", async () => {
      const { fetchJson } = await import("../../fetch-helpers");
      const mockFetchJson = vi.mocked(fetchJson);

      mockFetchJson.mockResolvedValueOnce(jsonFetchResult(fixture));

      const adapter = createGoogleCalendarAdapter(testConfig);
      await adapter.fetch();

      const call = mockFetchJson.mock.calls[0][0];
      expect(call.params?.key).toBe("test-api-key");
    });
  });

  describe("parse()", () => {
    it("should extract valid events from JSON response", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(fixture));

      // 11 total items: 1 cancelled (evt008), 1 no summary (evt010) = 9 valid
      expect(events).toHaveLength(9);
    });

    it("should filter out cancelled events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(fixture));

      const cancelled = events.find((e) => e.id === "evt008_cancelled");
      expect(cancelled).toBeUndefined();
    });

    it("should filter out events without a summary", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(fixture));

      const noSummary = events.find((e) => e.id === "evt010_nosummary");
      expect(noSummary).toBeUndefined();
    });

    it("should throw if FetchResult is not JSON", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const htmlResult: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(htmlResult)).toThrow(
        'Google Calendar adapter expects JSON FetchResult, got "html"'
      );
    });

    it("should handle missing items array gracefully", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult({ kind: "calendar#events" }));
      expect(events).toHaveLength(0);
    });

    it("should handle null response data gracefully", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(null));
      expect(events).toHaveLength(0);
    });
  });

  describe("normalize()", () => {
    it("should map events to NormalizedEvent format", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // 9 parsed, minus 4 excluded (karaoke, open mic, art & crafts, bingo) = 5
      expect(normalized).toHaveLength(5);

      const first = normalized[0];
      expect(first.sourceId).toBe("gcal:evt001");
      expect(first.sourceName).toBe("gcal-blue-moon-tavern");
      expect(first.title).toBe("The Warlocks, Dead Meadow");
      expect(first.venue.name).toBe("Blue Moon Tavern");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("712 NE 45th St, Seattle, WA 98105");
      expect(first.eventUrl).toBe(
        "https://www.google.com/calendar/event?eid=evt001"
      );
    });

    it("should extract comma-separated artists", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].artists).toEqual(["The Warlocks", "Dead Meadow"]);
    });

    it("should extract artists split by 'w/'", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "Hound & The Fury w/ Night Blooms" — should NOT split on &
      const hound = normalized.find((e) =>
        e.title.includes("Hound & The Fury")
      );
      expect(hound?.artists).toEqual(["Hound & The Fury", "Night Blooms"]);
    });

    it("should extract artists split by 'with'", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "Moon Duo with Mazes, Soft Kill"
      const moonDuo = normalized.find((e) => e.title.includes("Moon Duo"));
      expect(moonDuo?.artists).toEqual(["Moon Duo", "Mazes", "Soft Kill"]);
    });

    it("should exclude karaoke events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const karaoke = normalized.find((e) => e.title.includes("Karaoke"));
      expect(karaoke).toBeUndefined();
    });

    it("should exclude open mic events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const openMic = normalized.find((e) => e.title.includes("Open Mic"));
      expect(openMic).toBeUndefined();
    });

    it("should exclude art & crafts events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const artCrafts = normalized.find((e) =>
        e.title.includes("Art & Crafts")
      );
      expect(artCrafts).toBeUndefined();
    });

    it("should exclude bingo events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const bingo = normalized.find((e) => e.title.includes("Bingo"));
      expect(bingo).toBeUndefined();
    });

    it("should extract date from timed events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "2026-04-18T21:00:00-07:00" → date "2026-04-18"
      expect(normalized[0].eventDate).toBe("2026-04-18");
    });

    it("should include startTime for timed events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].startTime).toBe("2026-04-18T21:00:00-07:00");
    });

    it("should handle all-day events", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const allDay = normalized.find((e) =>
        e.title.includes("Music Festival")
      );
      expect(allDay).toBeDefined();
      expect(allDay!.eventDate).toBe("2026-05-10");
      expect(allDay!.startTime).toBeUndefined();
    });

    it("should strip HTML from description", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // First event has HTML description
      expect(normalized[0].description).toBe(
        "Psychedelic rock double bill!\nGet tickets"
      );
      expect(normalized[0].description).not.toContain("<p>");
      expect(normalized[0].description).not.toContain("<br");
    });

    it("should handle null description", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "Moon Duo with Mazes, Soft Kill" has null description
      const moonDuo = normalized.find((e) => e.title.includes("Moon Duo"));
      expect(moonDuo?.description).toBeUndefined();
    });

    it("should decode HTML entities in description", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Sleater-Kinney has &amp; in description
      const sk = normalized.find((e) => e.title.includes("Sleater-Kinney"));
      expect(sk?.description).toContain("& special guests");
      expect(sk?.description).not.toContain("&amp;");
    });

    it("should use single artist when no separator found", () => {
      const adapter = createGoogleCalendarAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      const sk = normalized.find((e) => e.title === "Sleater-Kinney");
      expect(sk?.artists).toEqual(["Sleater-Kinney"]);
    });
  });
});

describe("helper functions", () => {
  describe("shouldExclude()", () => {
    const patterns = testConfig.excludePatterns;

    it("should match karaoke (case-insensitive)", () => {
      expect(shouldExclude("KARAOKE NIGHT", patterns)).toBe(true);
      expect(shouldExclude("Tuesday Karaoke", patterns)).toBe(true);
    });

    it("should match open mic", () => {
      expect(shouldExclude("Open Mic Night", patterns)).toBe(true);
      expect(shouldExclude("OPEN  MIC", patterns)).toBe(true); // \s+ matches multiple spaces
      expect(shouldExclude("OpenMic", patterns)).toBe(false); // no space
    });

    it("should match art & crafts variations", () => {
      expect(shouldExclude("Art & Crafts", patterns)).toBe(true);
      expect(shouldExclude("Art+Crafts", patterns)).toBe(true);
      expect(shouldExclude("Art&Crafts", patterns)).toBe(true);
    });

    it("should match bingo", () => {
      expect(shouldExclude("Bingo Night", patterns)).toBe(true);
    });

    it("should not match music events", () => {
      expect(shouldExclude("The Warlocks, Dead Meadow", patterns)).toBe(false);
      expect(shouldExclude("Sleater-Kinney", patterns)).toBe(false);
    });
  });

  describe("extractArtists()", () => {
    it("should split on comma-space", () => {
      expect(extractArtists("Band A, Band B, Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("should split on ' w/ '", () => {
      expect(extractArtists("Main Act w/ Opener")).toEqual([
        "Main Act",
        "Opener",
      ]);
    });

    it("should split on ' with ' (case-insensitive)", () => {
      expect(extractArtists("Main Act WITH Opener")).toEqual([
        "Main Act",
        "Opener",
      ]);
    });

    it("should NOT split on '&'", () => {
      expect(extractArtists("Hound & The Fury")).toEqual([
        "Hound & The Fury",
      ]);
    });

    it("should handle combined separators", () => {
      expect(extractArtists("A with B, C")).toEqual(["A", "B", "C"]);
    });

    it("should return single artist when no separator", () => {
      expect(extractArtists("Sleater-Kinney")).toEqual(["Sleater-Kinney"]);
    });

    it("should trim whitespace from artist names", () => {
      expect(extractArtists("  Band A ,  Band B  ")).toEqual([
        "Band A",
        "Band B",
      ]);
    });
  });

  describe("stripHtml()", () => {
    it("should remove HTML tags", () => {
      expect(stripHtml("<p>Hello <b>world</b></p>")).toBe("Hello world");
    });

    it("should convert <br> to newlines", () => {
      expect(stripHtml("Line 1<br>Line 2")).toBe("Line 1\nLine 2");
      expect(stripHtml("Line 1<br/>Line 2")).toBe("Line 1\nLine 2");
      expect(stripHtml("Line 1<br />Line 2")).toBe("Line 1\nLine 2");
    });

    it("should decode HTML entities", () => {
      expect(stripHtml("&amp; &lt; &gt; &quot; &#39;")).toBe('& < > " \'');
    });

    it("should decode &nbsp;", () => {
      expect(stripHtml("hello&nbsp;world")).toBe("hello world");
    });

    it("should return undefined for empty or null input", () => {
      expect(stripHtml(undefined)).toBeUndefined();
      expect(stripHtml("")).toBeUndefined();
    });

    it("should return undefined when HTML contains only tags", () => {
      expect(stripHtml("<p></p>")).toBeUndefined();
    });

    it("should trim whitespace", () => {
      expect(stripHtml("  hello  ")).toBe("hello");
    });
  });
});
