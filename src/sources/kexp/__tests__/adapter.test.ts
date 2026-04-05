import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createKexpAdapter, extractArtists, parseKexpDatetime } from "../adapter";
import type { FetchResult } from "../../types";

const adapter = createKexpAdapter();

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "fixtures", name), "utf-8");
}

function htmlFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://kexp.org/events/kexp-events/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("KEXP adapter", () => {
  describe("parse()", () => {
    it("should extract events from article.aldryn-events-article elements", () => {
      const html = loadFixture("events.html");
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(4);
    });

    it("should correctly parse structured addeventatc fields", () => {
      const html = loadFixture("events.html");
      const events = adapter.parse(htmlFetchResult(html));

      const first = events[0];
      expect(first.title).toBe("Six Degrees Week 2026");
      expect(first.startDatetime).toBe("03/20/2026 19:00");
      expect(first.endDatetime).toBe("03/27/2026 19:00");
      expect(first.timezone).toBe("America/Los_Angeles");
      expect(first.location).toBe("KEXP Studio (NW Rooms)");
      expect(first.eventUrl).toBe("/events/kexp-events/six-degrees-week-2026/");
      expect(first.imageUrl).toBe("/media/uploads/events/six-degrees.jpg");
    });

    it("should handle events without end time or image", () => {
      const html = loadFixture("events.html");
      const events = adapter.parse(htmlFetchResult(html));

      const second = events[1];
      expect(second.title).toBe("Japanese Breakfast LIVE on KEXP");
      expect(second.startDatetime).toBe("04/05/2026 12:00");
      expect(second.endDatetime).toBeUndefined();
      expect(second.imageUrl).toBeUndefined();
    });

    it("should parse description HTML", () => {
      const html = loadFixture("events.html");
      const events = adapter.parse(htmlFetchResult(html));

      expect(events[0].description).toContain("live performances");
      expect(events[0].description).toContain("<strong>");
    });

    it("should throw if FetchResult is not HTML", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'KEXP adapter expects HTML FetchResult, got "json"'
      );
    });

    it("should handle empty HTML gracefully", () => {
      const events = adapter.parse(
        htmlFetchResult("<html><body></body></html>")
      );
      expect(events).toHaveLength(0);
    });

    it("should skip articles missing title or start time", () => {
      const html = `<html><body>
        <article class="aldryn-events-article">
          <div class="addeventatc">
            <span class="start"></span>
            <span class="title"></span>
          </div>
        </article>
      </body></html>`;
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(0);
    });
  });

  describe("normalize()", () => {
    it("should map KEXP events to NormalizedEvent", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized).toHaveLength(4);

      const first = normalized[0];
      expect(first.sourceId).toBe("kexp:six-degrees-week-2026");
      expect(first.sourceName).toBe("kexp");
      expect(first.title).toBe("Six Degrees Week 2026");
      expect(first.artists).toEqual(["Six Degrees Week 2026"]);
      expect(first.venue.name).toBe("KEXP Studio (NW Rooms)");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("472 1st Ave N, Seattle, WA 98109");
      expect(first.eventDate).toBe("2026-03-20");
      expect(first.startTime).toBe("2026-03-20T19:00:00");
      expect(first.eventUrl).toBe(
        "https://kexp.org/events/kexp-events/six-degrees-week-2026/"
      );
      expect(first.imageUrl).toBe(
        "https://kexp.org/media/uploads/events/six-degrees.jpg"
      );
    });

    it("should strip 'LIVE on KEXP' from artist names", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      const second = normalized[1];
      expect(second.artists).toEqual(["Japanese Breakfast"]);
    });

    it("should strip 'Presents:' prefix and '(OPEN TO THE PUBLIC)' and split artists", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      const third = normalized[2];
      expect(third.artists).toEqual(["Shabazz Palaces", "Stas THEE Boss"]);
    });

    it("should prepend kexp.org to relative image URLs", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized[0].imageUrl).toBe(
        "https://kexp.org/media/uploads/events/six-degrees.jpg"
      );
    });

    it("should preserve absolute image URLs", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized[3].imageUrl).toBe(
        "https://cdn.kexp.org/events/album-art.jpg"
      );
    });

    it("should prepend kexp.org to relative event URLs", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized[0].eventUrl).toBe(
        "https://kexp.org/events/kexp-events/six-degrees-week-2026/"
      );
    });

    it("should strip HTML tags from descriptions", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized[0].description).toBe(
        "Join us for an incredible week of live performances from around the world."
      );
      expect(normalized[0].description).not.toContain("<");
    });

    it("should handle event without description", () => {
      const html = loadFixture("events.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized[1].description).toBeUndefined();
    });

    it("should use location as venue name, falling back to default", () => {
      const normalized = adapter.normalize([
        {
          title: "Test Event",
          startDatetime: "01/15/2026 20:00",
          timezone: "America/Los_Angeles",
          location: "",
        },
      ]);

      expect(normalized[0].venue.name).toBe("KEXP");
    });

    it("should skip events with unparseable datetimes", () => {
      const normalized = adapter.normalize([
        {
          title: "Bad Date Event",
          startDatetime: "not-a-date",
          timezone: "America/Los_Angeles",
          location: "Somewhere",
        },
      ]);

      expect(normalized).toHaveLength(0);
    });

    it("should generate slug from title when eventUrl is missing", () => {
      const normalized = adapter.normalize([
        {
          title: "Some Cool Event!",
          startDatetime: "07/04/2026 18:00",
          timezone: "America/Los_Angeles",
          location: "KEXP Studio",
        },
      ]);

      expect(normalized[0].sourceId).toBe("kexp:some-cool-event");
    });
  });

  describe("extractArtists()", () => {
    it("should strip 'LIVE on KEXP'", () => {
      expect(extractArtists("Japanese Breakfast LIVE on KEXP")).toEqual([
        "Japanese Breakfast",
      ]);
    });

    it("should strip '(OPEN TO THE PUBLIC)'", () => {
      expect(extractArtists("Big Thief (OPEN TO THE PUBLIC)")).toEqual([
        "Big Thief",
      ]);
    });

    it("should strip 'Presents:' prefix", () => {
      expect(extractArtists("KEXP Presents: Fleet Foxes")).toEqual([
        "Fleet Foxes",
      ]);
    });

    it("should split on 'with'", () => {
      expect(
        extractArtists("Shabazz Palaces with Stas THEE Boss")
      ).toEqual(["Shabazz Palaces", "Stas THEE Boss"]);
    });

    it("should handle combined patterns", () => {
      expect(
        extractArtists(
          "KEXP Presents: Shabazz Palaces with Stas THEE Boss (OPEN TO THE PUBLIC)"
        )
      ).toEqual(["Shabazz Palaces", "Stas THEE Boss"]);
    });

    it("should return title as-is when no patterns match", () => {
      expect(extractArtists("Six Degrees Week 2026")).toEqual([
        "Six Degrees Week 2026",
      ]);
    });
  });

  describe("parseKexpDatetime()", () => {
    it("should parse MM/DD/YYYY HH:mm format", () => {
      const result = parseKexpDatetime(
        "03/20/2026 19:00",
        "America/Los_Angeles"
      );
      expect(result).toEqual({
        date: "2026-03-20",
        iso: "2026-03-20T19:00:00",
      });
    });

    it("should parse midnight correctly", () => {
      const result = parseKexpDatetime(
        "12/31/2026 00:00",
        "America/Los_Angeles"
      );
      expect(result).toEqual({
        date: "2026-12-31",
        iso: "2026-12-31T00:00:00",
      });
    });

    it("should return null for invalid format", () => {
      expect(parseKexpDatetime("not-a-date", "America/Los_Angeles")).toBeNull();
      expect(parseKexpDatetime("", "America/Los_Angeles")).toBeNull();
      expect(
        parseKexpDatetime("2026-03-20T19:00:00", "America/Los_Angeles")
      ).toBeNull();
    });
  });

  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      expect(adapter.name).toBe("kexp");
      expect(adapter.priority).toBe(6);
    });

    it("should have scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });
  });
});
