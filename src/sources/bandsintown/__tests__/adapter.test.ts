import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createBandsintownAdapter } from "../adapter";
import type { FetchResult } from "../../types";
import type { BandsintownRawEvent } from "../types";

const adapter = createBandsintownAdapter({
  appId: "test-app-id",
  artists: ["Fleet Foxes"],
});

function loadFixture(): BandsintownRawEvent[] {
  const raw = readFileSync(
    join(__dirname, "fixtures", "sample.json"),
    "utf-8"
  );
  return JSON.parse(raw);
}

function jsonFetchResult(data: unknown): FetchResult {
  return {
    kind: "json",
    data,
    url: "https://rest.bandsintown.com",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

describe("Bandsintown adapter", () => {
  describe("parse()", () => {
    it("should extract valid events from JSON response", () => {
      const data = loadFixture();
      const events = adapter.parse(jsonFetchResult(data));
      expect(events).toHaveLength(3);
    });

    it("should filter out events missing required fields", () => {
      const data = [
        { id: "1", datetime: "2026-04-20T19:00:00" }, // missing venue entirely
        { id: "2", datetime: "2026-04-20T19:00:00", venue: {} }, // missing venue.name
        {
          id: "3",
          datetime: "2026-04-20T19:00:00",
          venue: {
            name: "Place",
            city: "Seattle",
            region: "WA",
            country: "US",
            latitude: "47.6",
            longitude: "-122.3",
          },
          lineup: [],
          offers: [],
          artist: { name: "Test" },
        }, // valid — has all required fields
      ];
      const events = adapter.parse(jsonFetchResult(data));
      expect(events).toHaveLength(1);
      expect(events[0].id).toBe("3");
    });

    it("should throw if FetchResult is not JSON", () => {
      const htmlResult: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(htmlResult)).toThrow(
        'Bandsintown adapter expects JSON FetchResult, got "html"'
      );
    });

    it("should handle non-array response gracefully", () => {
      const events = adapter.parse(
        jsonFetchResult({ error: "not found" })
      );
      expect(events).toHaveLength(0);
    });
  });

  describe("normalize()", () => {
    it("should map Bandsintown events to NormalizedEvent", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      expect(normalized).toHaveLength(3);

      const first = normalized[0];
      expect(first.sourceId).toBe("bandsintown:101234567");
      expect(first.sourceName).toBe("bandsintown");
      expect(first.title).toBe("Fleet Foxes");
      expect(first.artists).toEqual(["Fleet Foxes", "Grizzly Bear"]);
      expect(first.venue.name).toBe("The Showbox");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("1426 1st Ave");
      expect(first.venue.latitude).toBeCloseTo(47.6082);
      expect(first.venue.longitude).toBeCloseTo(-122.3401);
      expect(first.eventDate).toBe("2026-04-20");
      expect(first.startTime).toBe("2026-04-20T19:30:00");
      expect(first.eventUrl).toBe("https://bandsintown.com/e/101234567");
      expect(first.description).toBe("An evening with Fleet Foxes");
      expect(first.imageUrl).toBe(
        "https://photos.bandsintown.com/large/fleet-foxes.jpg"
      );
    });

    it("should construct title from artist + venue when title is empty", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      const second = normalized[1];
      expect(second.title).toBe("Car Seat Headrest at Neumos");
    });

    it("should fall back to artist name when lineup is empty", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      const second = normalized[1];
      expect(second.artists).toEqual(["Car Seat Headrest"]);
    });

    it("should handle invalid lat/lng as undefined", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      const third = normalized[2];
      expect(third.venue.latitude).toBeUndefined();
      expect(third.venue.longitude).toBeUndefined();
    });

    it("should prefer direct url over offers url", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      // First event has both url and offers
      expect(normalized[0].eventUrl).toBe(
        "https://bandsintown.com/e/101234567"
      );
    });

    it("should fall back to first available offer url when no direct url", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      // Third event has no direct url but has offers
      const third = normalized[2];
      expect(third.eventUrl).toBe(
        "https://bandsintown.com/tickets/101234569"
      );
    });

    it("should use thumb_url when image_url is missing", () => {
      const data = loadFixture();
      const parsed = adapter.parse(jsonFetchResult(data));
      const normalized = adapter.normalize(parsed);

      const second = normalized[1];
      expect(second.imageUrl).toBe(
        "https://photos.bandsintown.com/thumb/csh.jpg"
      );
    });
  });

  describe("adapter metadata", () => {
    it("should have correct name and priority", () => {
      expect(adapter.name).toBe("bandsintown");
      expect(adapter.priority).toBe(4);
    });

    it("should have API fetch config with apiKey auth", () => {
      expect(adapter.fetchConfig.kind).toBe("api");
      if (adapter.fetchConfig.kind === "api") {
        expect(adapter.fetchConfig.auth.kind).toBe("apiKey");
      }
    });
  });
});
