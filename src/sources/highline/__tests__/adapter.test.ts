import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createHighlineAdapter, parseDateLabel, scrapeEventDates } from "../adapter";
import type { FetchResult } from "../../types";
import type { HighlineRawEvent } from "../types";

const adapter = createHighlineAdapter();

function loadFixture(name: string): string {
  return readFileSync(join(__dirname, "fixtures", name), "utf-8");
}

function htmlFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://www.highlineseattle.com/calendar/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Highline adapter", () => {
  describe("parseDateLabel()", () => {
    it("should parse 'Fri 8/14' into ISO date", () => {
      expect(parseDateLabel("Fri 8/14", 2026)).toBe("2026-08-14");
    });

    it("should parse 'Sat 12/3' with single-digit day", () => {
      expect(parseDateLabel("Sat 12/3", 2026)).toBe("2026-12-03");
    });

    it("should parse bare date without day name", () => {
      expect(parseDateLabel("8/14", 2026)).toBe("2026-08-14");
    });

    it("should return null for invalid input", () => {
      expect(parseDateLabel("no date here", 2026)).toBeNull();
    });

    it("should return null for invalid month", () => {
      expect(parseDateLabel("Fri 13/14", 2026)).toBeNull();
    });

    it("should return null for invalid day", () => {
      expect(parseDateLabel("Fri 8/32", 2026)).toBeNull();
    });

    it("should handle padded dates like 08/05", () => {
      expect(parseDateLabel("Mon 08/05", 2026)).toBe("2026-08-05");
    });
  });

  describe("scrapeEventDates()", () => {
    it("should extract event URL to date mappings from calendar HTML", () => {
      const html = loadFixture("sample.html");
      const dateMap = scrapeEventDates(html, 2026);

      // The FM Attack event link should map to 8/14
      const fmAttackUrl = "https://www.highlineseattle.com/e/fm-attack-betamaxx-mecha-maiko-michael-weber-96057411303";
      expect(dateMap.get(fmAttackUrl)).toBe("2026-08-14");
    });

    it("should map multiple events to their respective dates", () => {
      const html = loadFixture("sample.html");
      const dateMap = scrapeEventDates(html, 2026);

      const sheUrl = "https://www.highlineseattle.com/e/she-past-away-94811472667";
      expect(dateMap.get(sheUrl)).toBe("2026-09-12");
    });

    it("should return empty map for HTML with no calendar dates", () => {
      const dateMap = scrapeEventDates("<html><body></body></html>", 2026);
      expect(dateMap.size).toBe(0);
    });
  });

  describe("parse()", () => {
    it("should extract Event items from LD+JSON", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(2);
    });

    it("should correctly parse event fields from LD+JSON", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));

      expect(events[0].name).toBe(
        "FM Attack, Betamaxx, Mecha Maiko, Michael Weber"
      );
      expect(events[0].location.name).toBe("Highline");
      expect(events[0].location.address.streetAddress).toBe(
        "210 Broadway East"
      );
      expect(events[0].location.address.addressLocality).toBe("Seattle");
      expect(events[0].performer).toHaveLength(4);
      expect(events[0].performer![0].name).toBe("FM Attack");
      expect(events[0].performer![3].name).toBe("Michael Weber");
      expect(events[0].url).toBe(
        "https://www.highlineseattle.com/e/fm-attack-betamaxx-mecha-maiko-michael-weber-96057411303/"
      );
    });

    it("should inject startDate from calendar grid into parsed events", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));

      // Current year is used; the fixture has 8/14 and 9/12
      const year = new Date().getFullYear();
      expect(events[0].startDate).toBe(`${year}-08-14`);
      expect(events[1].startDate).toBe(`${year}-09-12`);
    });

    it("should skip non-Event LD+JSON blocks", () => {
      const html = loadFixture("sample.html");
      const events = adapter.parse(htmlFetchResult(html));
      const names = events.map((e) => e.name);
      expect(names).not.toContain("Highline Seattle");
    });

    it("should throw if FetchResult is not HTML", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Highline adapter expects HTML FetchResult, got "json"'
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

    it("should handle LD+JSON array format", () => {
      const html = `<html><head>
        <script type="application/ld+json">[
          {
            "@type": "Event",
            "name": "Test Show",
            "url": "https://www.highlineseattle.com/e/test-show-123/",
            "location": {"@type": "Place", "name": "Highline", "address": {"addressLocality": "Seattle"}}
          }
        ]</script>
      </head><body>
        <div>Fri 4/10</div>
        <a href="/e/test-show-123/">Test</a>
      </body></html>`;
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(1);
      expect(events[0].name).toBe("Test Show");
    });

    it("should parse events that have no matching date in calendar", () => {
      const html = `<html><head>
        <script type="application/ld+json">{
          "@type": "Event",
          "name": "Orphan Event",
          "url": "https://www.highlineseattle.com/e/orphan-456/",
          "location": {"@type": "Place", "name": "Highline", "address": {}}
        }</script>
      </head><body></body></html>`;
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(1);
      expect(events[0].startDate).toBeUndefined();
    });
  });

  describe("normalize()", () => {
    it("should map Highline events to NormalizedEvent", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      expect(normalized).toHaveLength(2);

      const first = normalized[0];
      expect(first.sourceId).toBe(
        "highline:https://www.highlineseattle.com/e/fm-attack-betamaxx-mecha-maiko-michael-weber-96057411303/"
      );
      expect(first.sourceName).toBe("highline");
      expect(first.title).toBe(
        "FM Attack, Betamaxx, Mecha Maiko, Michael Weber"
      );
      expect(first.artists).toEqual([
        "FM Attack",
        "Betamaxx",
        "Mecha Maiko",
        "Michael Weber",
      ]);
      expect(first.venue.name).toBe("Highline");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("210 Broadway East");
      expect(first.eventUrl).toBe(
        "https://www.highlineseattle.com/e/fm-attack-betamaxx-mecha-maiko-michael-weber-96057411303/"
      );
      expect(first.description).toBe(
        "FM Attack, Betamaxx, Mecha Maiko, Michael Weber"
      );
      expect(first.imageUrl).toContain("img.evbuc.com");
    });

    it("should set eventDate from injected startDate", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      const year = new Date().getFullYear();
      expect(normalized[0].eventDate).toBe(`${year}-08-14`);
      expect(normalized[1].eventDate).toBe(`${year}-09-12`);
    });

    it("should set eventDate to 'unknown' when startDate is missing", () => {
      const normalized = adapter.normalize([
        {
          "@type": "Event",
          name: "Mystery Show",
          url: "https://www.highlineseattle.com/e/mystery-999/",
          location: {
            "@type": "Place",
            name: "Highline",
            address: { addressLocality: "Seattle" },
          },
        },
      ]);

      expect(normalized[0].eventDate).toBe("unknown");
    });

    it("should not set startTime when startDate has no time component", () => {
      const html = loadFixture("sample.html");
      const raw = adapter.parse(htmlFetchResult(html));
      const normalized = adapter.normalize(raw);

      // Calendar-scraped dates are date-only (no time component)
      expect(normalized[0].startTime).toBeUndefined();
      expect(normalized[1].startTime).toBeUndefined();
    });

    it("should handle event with no performers", () => {
      const normalized = adapter.normalize([
        {
          "@type": "Event",
          name: "Open Mic Night",
          url: "https://www.highlineseattle.com/e/open-mic/",
          startDate: "2026-05-01",
          location: {
            "@type": "Place",
            name: "Highline",
            address: { addressLocality: "Seattle" },
          },
        },
      ]);

      expect(normalized[0].artists).toEqual([]);
      expect(normalized[0].title).toBe("Open Mic Night");
    });

    it("should default city to Seattle when addressLocality is missing", () => {
      const normalized = adapter.normalize([
        {
          "@type": "Event",
          name: "Test",
          url: "https://www.highlineseattle.com/e/test/",
          startDate: "2026-05-01",
          location: {
            "@type": "Place",
            name: "Highline",
            address: {},
          },
        },
      ]);

      expect(normalized[0].venue.city).toBe("Seattle");
    });

    it("should default venue name to Highline when location name is empty", () => {
      const normalized = adapter.normalize([
        {
          "@type": "Event",
          name: "Test",
          url: "https://www.highlineseattle.com/e/test/",
          startDate: "2026-05-01",
          location: {
            "@type": "Place",
            name: "",
            address: {},
          },
        },
      ]);

      expect(normalized[0].venue.name).toBe("Highline");
    });

    it("should handle missing optional fields gracefully", () => {
      const normalized = adapter.normalize([
        {
          "@type": "Event",
          name: "Minimal Event",
          url: "https://www.highlineseattle.com/e/minimal/",
          startDate: "2026-06-01",
          location: {
            "@type": "Place",
            name: "Highline",
            address: { addressLocality: "Seattle" },
          },
        },
      ]);

      expect(normalized[0].description).toBeUndefined();
      expect(normalized[0].imageUrl).toBeUndefined();
      expect(normalized[0].venue.address).toBeUndefined();
    });
  });

  describe("adapter metadata", () => {
    it("should have correct name", () => {
      expect(adapter.name).toBe("highline");
    });

    it("should have priority 7 (venue-direct)", () => {
      expect(adapter.priority).toBe(7);
    });

    it("should have scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });

    it("should target the Highline calendar URL", () => {
      if (adapter.fetchConfig.kind === "scrape") {
        expect(adapter.fetchConfig.url).toBe(
          "https://www.highlineseattle.com/calendar/"
        );
      }
    });
  });
});
