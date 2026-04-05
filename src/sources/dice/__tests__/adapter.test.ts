import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createDiceAdapter, SEATTLE_DICE_VENUES } from "../adapter";
import type { DiceVenueConfig } from "../adapter";
import type { FetchResult } from "../../types";
import type { DiceRawEvent, DiceApiResponse } from "../types";

// Mock fetchJson to avoid real HTTP calls in tests
vi.mock("../../fetch-helpers", () => ({
  fetchJson: vi.fn(),
}));

const fixture: DiceApiResponse = JSON.parse(
  readFileSync(join(__dirname, "fixtures", "sample.json"), "utf-8")
);

const testConfig: DiceVenueConfig = {
  name: "dice-sunset-tavern",
  apiKey: "test-api-key",
  filters: { "filter[promoters][]": "Bars We Like, Inc dba Sunset Tavern" },
  defaultVenue: "The Sunset Tavern",
  city: "Seattle",
  priority: 7,
};

function jsonFetchResult(data: unknown): FetchResult {
  return {
    kind: "json",
    data,
    url: "https://partners-endpoint.dice.fm/api/v2/events",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("dice adapter", () => {
  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      const adapter = createDiceAdapter(testConfig);
      expect(adapter.name).toBe("dice-sunset-tavern");
      expect(adapter.priority).toBe(7);
    });

    it("should have API fetch config with apiKey auth in header", () => {
      const adapter = createDiceAdapter(testConfig);
      expect(adapter.fetchConfig.kind).toBe("api");
      if (adapter.fetchConfig.kind === "api") {
        expect(adapter.fetchConfig.auth.kind).toBe("apiKey");
        if (adapter.fetchConfig.auth.kind === "apiKey") {
          expect(adapter.fetchConfig.auth.in).toBe("header");
          expect(adapter.fetchConfig.auth.paramName).toBe("x-api-key");
        }
      }
    });
  });

  describe("SEATTLE_DICE_VENUES", () => {
    it("should have Sunset Tavern and Vera Project configs", () => {
      expect(SEATTLE_DICE_VENUES).toHaveLength(2);
      expect(SEATTLE_DICE_VENUES[0].name).toBe("dice-sunset-tavern");
      expect(SEATTLE_DICE_VENUES[1].name).toBe("dice-vera-project");
    });

    it("should have correct default venues", () => {
      expect(SEATTLE_DICE_VENUES[0].defaultVenue).toBe("The Sunset Tavern");
      expect(SEATTLE_DICE_VENUES[1].defaultVenue).toBe("The Vera Project");
    });

    it("should have array filter for Vera Project venues", () => {
      const vera = SEATTLE_DICE_VENUES[1];
      expect(vera.filters["filter[venues][]"]).toEqual([
        "The Vera Project",
        "The Black Lodge",
      ]);
    });
  });

  describe("fetch()", () => {
    beforeEach(() => {
      vi.resetAllMocks();
    });

    it("should paginate until links.next is null", async () => {
      const { fetchJson } = await import("../../fetch-helpers");
      const mockFetchJson = vi.mocked(fetchJson);

      // First page has a next link
      const page1Response: DiceApiResponse = {
        data: [fixture.data[0]],
        links: {
          self: "https://partners-endpoint.dice.fm/api/v2/events?page[number]=1",
          next: "https://partners-endpoint.dice.fm/api/v2/events?page[number]=2",
        },
      };

      // Second page has no next link
      const page2Response: DiceApiResponse = {
        data: [fixture.data[1]],
        links: {
          self: "https://partners-endpoint.dice.fm/api/v2/events?page[number]=2",
          next: null,
        },
      };

      mockFetchJson
        .mockResolvedValueOnce({
          kind: "json",
          data: page1Response,
          url: "https://partners-endpoint.dice.fm/api/v2/events",
          fetchedAt: new Date(),
        })
        .mockResolvedValueOnce({
          kind: "json",
          data: page2Response,
          url: "https://partners-endpoint.dice.fm/api/v2/events",
          fetchedAt: new Date(),
        });

      const adapter = createDiceAdapter(testConfig);
      const result = await adapter.fetch();

      expect(mockFetchJson).toHaveBeenCalledTimes(2);
      expect(result.kind).toBe("json");
      if (result.kind === "json") {
        const data = result.data as DiceApiResponse;
        expect(data.data).toHaveLength(2);
      }
    });

    it("should pass x-api-key header to fetchJson", async () => {
      const { fetchJson } = await import("../../fetch-helpers");
      const mockFetchJson = vi.mocked(fetchJson);

      mockFetchJson.mockResolvedValueOnce({
        kind: "json",
        data: { data: [], links: { self: "", next: null } },
        url: "test",
        fetchedAt: new Date(),
      });

      const adapter = createDiceAdapter(testConfig);
      await adapter.fetch();

      expect(mockFetchJson).toHaveBeenCalledWith(
        expect.objectContaining({
          headers: { "x-api-key": "test-api-key" },
        })
      );
    });

    it("should include filter params in the URL", async () => {
      const { fetchJson } = await import("../../fetch-helpers");
      const mockFetchJson = vi.mocked(fetchJson);

      mockFetchJson.mockResolvedValueOnce({
        kind: "json",
        data: { data: [], links: { self: "", next: null } },
        url: "test",
        fetchedAt: new Date(),
      });

      const adapter = createDiceAdapter(testConfig);
      await adapter.fetch();

      const calledUrl = mockFetchJson.mock.calls[0][0].url;
      expect(calledUrl).toContain("filter%5Bpromoters%5D%5B%5D=");
      expect(calledUrl).toContain("types=linkout%2Cevent");
    });
  });

  describe("parse()", () => {
    it("should extract valid events from JSON response", () => {
      const adapter = createDiceAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(fixture));

      // 5 total events in fixture, but 2 are invalid (empty name, empty url)
      expect(events).toHaveLength(3);
    });

    it("should filter out events missing required fields", () => {
      const adapter = createDiceAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(fixture));

      // All valid events should have id, name, date, and url
      for (const e of events) {
        expect(e.id).toBeTruthy();
        expect(e.name).toBeTruthy();
        expect(e.date).toBeTruthy();
        expect(e.url).toBeTruthy();
      }
    });

    it("should throw if FetchResult is not JSON", () => {
      const adapter = createDiceAdapter(testConfig);
      const htmlResult: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(htmlResult)).toThrow(
        'Dice adapter expects JSON FetchResult, got "html"'
      );
    });

    it("should handle missing data array gracefully", () => {
      const adapter = createDiceAdapter(testConfig);
      const events = adapter.parse(
        jsonFetchResult({ error: "not found" })
      );
      expect(events).toHaveLength(0);
    });

    it("should handle null response data gracefully", () => {
      const adapter = createDiceAdapter(testConfig);
      const events = adapter.parse(jsonFetchResult(null));
      expect(events).toHaveLength(0);
    });
  });

  describe("normalize()", () => {
    it("should map Dice events to NormalizedEvent format", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized).toHaveLength(3);

      const first = normalized[0];
      expect(first.sourceId).toBe("dice:abc123");
      expect(first.sourceName).toBe("dice-sunset-tavern");
      expect(first.title).toBe("Alvvays with Slow Pulp");
      expect(first.venue.name).toBe("The Sunset Tavern");
      expect(first.venue.city).toBe("Seattle");
      expect(first.eventUrl).toBe("https://dice.fm/event/abc123-alvvays");
    });

    it("should extract artists from detailed_artists when available", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].artists).toEqual(["Alvvays", "Slow Pulp"]);
    });

    it("should fall back to event name when no artists listed", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Second event has empty detailed_artists and empty artists
      expect(normalized[1].artists).toEqual(["Local Showcase Night"]);
    });

    it("should convert UTC dates to local timezone", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "2026-04-15T03:00:00Z" in America/Los_Angeles = 2026-04-14 (8pm PDT)
      expect(normalized[0].eventDate).toBe("2026-04-14");
    });

    it("should convert UTC times to local timezone", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // "2026-04-15T03:00:00Z" in America/Los_Angeles = 20:00:00 PDT
      expect(normalized[0].startTime).toBe("2026-04-14T20:00:00");
    });

    it("should format price range in description", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // First event has two ticket types: $25.00 and $50.00
      expect(normalized[0].description).toContain("Price: $25.00 - $50.00");
    });

    it("should include age limit in description", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].description).toContain("Ages: 21+");
    });

    it("should include raw_description in description", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].description).toContain(
        "An incredible night of indie pop"
      );
    });

    it("should extract image URL from images array", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].imageUrl).toBe(
        "https://dice.fm/images/alvvays-event.jpg"
      );
    });

    it("should fall back to event_images when images array is empty", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Third event has event_images but no images array
      expect(normalized[2].imageUrl).toBe(
        "https://dice.fm/images/bigthief-sq.jpg"
      );
    });

    it("should use venues[0].name when venue string is empty", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Third event has empty venue string but venues array
      expect(normalized[2].venue.name).toBe("The Vera Project");
    });

    it("should fall back to defaultVenue when all venue fields are empty", () => {
      const adapter = createDiceAdapter(testConfig);
      const event: DiceRawEvent = {
        id: "no-venue",
        name: "Mystery Show",
        date: "2026-06-01T03:00:00Z",
        timezone: "America/Los_Angeles",
        venue: "",
        url: "https://dice.fm/event/no-venue",
      };

      const normalized = adapter.normalize([event]);
      expect(normalized[0].venue.name).toBe("The Sunset Tavern");
    });

    it("should format single price correctly", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Second event has single ticket type at $10.00
      expect(normalized[1].description).toContain("Price: $10.00");
      // Should NOT show a range
      expect(normalized[1].description).not.toContain(" - ");
    });

    it("should format price from cents correctly (3657 -> $36.57)", () => {
      const adapter = createDiceAdapter(testConfig);
      const parsed = adapter.parse(jsonFetchResult(fixture));
      const normalized = adapter.normalize(parsed);

      // Third event has price 3657 cents
      expect(normalized[2].description).toContain("$36.57");
    });
  });
});
