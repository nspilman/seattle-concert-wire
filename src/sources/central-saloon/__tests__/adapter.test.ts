import { describe, it, expect } from "vitest";
import { createCentralSaloonAdapter, extractArtists } from "../adapter";
import type { FetchResult } from "../../types";
import type { CentralSaloonRawEvent } from "../types";

const adapter = createCentralSaloonAdapter();

function htmlFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://centralsaloon.com/music-events/",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

/** Build a minimal LD+JSON HTML page from Event objects */
function buildLdJsonHtml(events: Record<string, unknown>[]): string {
  const scripts = events
    .map((e) => `<script type="application/ld+json">${JSON.stringify(e)}</script>`)
    .join("\n");
  return `<html><head>${scripts}</head><body></body></html>`;
}

const SAMPLE_EVENT: CentralSaloonRawEvent = {
  name: "Jo Passed . Plash . Fun Parents",
  startDate: "2026-04-10T21:00:00-07:00",
  endDate: "2026-04-11T01:00:00-07:00",
  description: "<p>Three great bands on one stage!</p>",
  image: "https://centralsaloon.com/wp-content/uploads/2026/04/jo-passed.jpg",
  url: "https://centralsaloon.com/events/jo-passed-plash-fun-parents/",
  location: {
    name: "Central Saloon",
    address: {
      streetAddress: "207 1st Ave S",
      addressLocality: "Seattle",
      addressRegion: "WA",
      postalCode: "98104",
    },
  },
  offers: {
    price: "10",
    priceCurrency: "USD",
    url: "https://centralsaloon.com/events/jo-passed-plash-fun-parents/",
    availability: "InStock",
  },
};

const SAMPLE_EVENT_COMMA: CentralSaloonRawEvent = {
  name: "Sleepover, Night Hikes, Rotten Tropics",
  startDate: "2026-04-12T20:00:00-07:00",
  url: "https://centralsaloon.com/events/sleepover-night-hikes-rotten-tropics/",
};

const SAMPLE_EVENT_WITH: CentralSaloonRawEvent = {
  name: "Thunderpussy with Absolute Monarch",
  startDate: "2026-04-15T21:00:00-07:00",
  url: "https://centralsaloon.com/events/thunderpussy-with-absolute-monarch/",
};

describe("Central Saloon adapter", () => {
  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      expect(adapter.name).toBe("central-saloon");
      expect(adapter.priority).toBe(7);
    });

    it("should have scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
      if (adapter.fetchConfig.kind === "scrape") {
        expect(adapter.fetchConfig.url).toBe(
          "https://centralsaloon.com/music-events/"
        );
      }
    });
  });

  describe("parse()", () => {
    it("should extract Event items from LD+JSON", () => {
      const html = buildLdJsonHtml([
        { "@type": "Event", ...SAMPLE_EVENT },
        { "@type": "Event", ...SAMPLE_EVENT_COMMA },
      ]);
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(2);
    });

    it("should accept MusicEvent @type as well", () => {
      const html = buildLdJsonHtml([
        { "@type": "MusicEvent", ...SAMPLE_EVENT },
      ]);
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(1);
    });

    it("should skip non-Event LD+JSON blocks", () => {
      const html = buildLdJsonHtml([
        { "@type": "WebPage", name: "Central Saloon Events" },
        { "@type": "Event", ...SAMPLE_EVENT },
      ]);
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(1);
      expect(events[0].name).toBe(SAMPLE_EVENT.name);
    });

    it("should skip events missing required fields", () => {
      const html = buildLdJsonHtml([
        { "@type": "Event", name: "No Date Event" }, // missing startDate
        { "@type": "Event", startDate: "2026-04-10" }, // missing name
        { "@type": "Event", ...SAMPLE_EVENT }, // valid
      ]);
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(1);
    });

    it("should handle LD+JSON arrays", () => {
      const arrayScript = `<script type="application/ld+json">${JSON.stringify([
        { "@type": "Event", ...SAMPLE_EVENT },
        { "@type": "Event", ...SAMPLE_EVENT_COMMA },
      ])}</script>`;
      const html = `<html><head>${arrayScript}</head><body></body></html>`;
      const events = adapter.parse(htmlFetchResult(html));
      expect(events).toHaveLength(2);
    });

    it("should throw if FetchResult is not HTML", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Central Saloon adapter expects HTML FetchResult, got "json"'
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
    it("should map events to NormalizedEvent with dot-separated artists", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT]);
      expect(normalized).toHaveLength(1);

      const first = normalized[0];
      expect(first.sourceId).toBe(
        "central-saloon:jo-passed-plash-fun-parents"
      );
      expect(first.sourceName).toBe("central-saloon");
      expect(first.title).toBe("Jo Passed . Plash . Fun Parents");
      expect(first.artists).toEqual(["Jo Passed", "Plash", "Fun Parents"]);
      expect(first.venue.name).toBe("Central Saloon");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("207 1st Ave S");
      expect(first.eventDate).toBe("2026-04-10");
      expect(first.startTime).toBe("2026-04-10T21:00:00-07:00");
      expect(first.eventUrl).toBe(
        "https://centralsaloon.com/events/jo-passed-plash-fun-parents/"
      );
      expect(first.description).toBe("Three great bands on one stage!");
      expect(first.imageUrl).toBe(
        "https://centralsaloon.com/wp-content/uploads/2026/04/jo-passed.jpg"
      );
    });

    it("should handle comma-separated artist names", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT_COMMA]);
      expect(normalized[0].artists).toEqual([
        "Sleepover",
        "Night Hikes",
        "Rotten Tropics",
      ]);
    });

    it("should handle 'with' artist separator", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT_WITH]);
      expect(normalized[0].artists).toEqual([
        "Thunderpussy",
        "Absolute Monarch",
      ]);
    });

    it("should fall back to default venue info when location is missing", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT_COMMA]);
      expect(normalized[0].venue.name).toBe("Central Saloon");
      expect(normalized[0].venue.city).toBe("Seattle");
      expect(normalized[0].venue.address).toBe(
        "207 1st Ave S, Seattle, WA 98104"
      );
    });

    it("should strip HTML from descriptions", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT]);
      expect(normalized[0].description).toBe(
        "Three great bands on one stage!"
      );
    });

    it("should handle undefined description", () => {
      const normalized = adapter.normalize([SAMPLE_EVENT_COMMA]);
      expect(normalized[0].description).toBeUndefined();
    });

    it("should generate slug from title+date when URL has no path", () => {
      const event: CentralSaloonRawEvent = {
        name: "Test Band",
        startDate: "2026-05-01T20:00:00-07:00",
      };
      const normalized = adapter.normalize([event]);
      expect(normalized[0].sourceId).toBe("central-saloon:test-band-2026-05-01");
    });

    it("should skip events with unparseable dates", () => {
      const event: CentralSaloonRawEvent = {
        name: "Bad Date Event",
        startDate: "",
      };
      const normalized = adapter.normalize([event]);
      expect(normalized).toHaveLength(0);
    });

    it("should omit startTime when startDate has no time component", () => {
      const event: CentralSaloonRawEvent = {
        name: "Date Only Event",
        startDate: "2026-05-01",
      };
      const normalized = adapter.normalize([event]);
      expect(normalized[0].startTime).toBeUndefined();
    });
  });

  describe("extractArtists()", () => {
    it("should split on dot separators", () => {
      expect(extractArtists("Jo Passed . Plash . Fun Parents")).toEqual([
        "Jo Passed",
        "Plash",
        "Fun Parents",
      ]);
    });

    it("should split on commas", () => {
      expect(extractArtists("Band A, Band B, Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("should split on 'with'", () => {
      expect(extractArtists("Main Act with Opener")).toEqual([
        "Main Act",
        "Opener",
      ]);
    });

    it("should split on 'w/'", () => {
      expect(extractArtists("Main Act w/ Opener")).toEqual([
        "Main Act",
        "Opener",
      ]);
    });

    it("should handle mixed separators (dot + with)", () => {
      expect(
        extractArtists("Band A . Band B with Band C")
      ).toEqual(["Band A", "Band B", "Band C"]);
    });

    it("should handle mixed separators (dot + comma)", () => {
      expect(
        extractArtists("Band A . Band B, Band C")
      ).toEqual(["Band A", "Band B", "Band C"]);
    });

    it("should return original title as single artist when no separators", () => {
      expect(extractArtists("Single Artist Name")).toEqual([
        "Single Artist Name",
      ]);
    });

    it("should strip 'Presents:' prefix", () => {
      expect(extractArtists("Someone Presents: The Band")).toEqual([
        "The Band",
      ]);
    });
  });
});
