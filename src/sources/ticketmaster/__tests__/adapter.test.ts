import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createTicketmasterAdapter } from "../adapter";
import type { FetchResult } from "../../types";
import type { TicketmasterRawEvent, TicketmasterApiResponse } from "../types";

const fixtureJson = JSON.parse(
  readFileSync(
    join(__dirname, "fixtures", "discovery-response.json"),
    "utf-8"
  )
) as TicketmasterApiResponse;

function makeAdapter() {
  return createTicketmasterAdapter({
    apiKey: "test-key",
    venueIds: ["KovZpZAJledA"],
  });
}

describe("ticketmaster adapter", () => {
  describe("parse()", () => {
    it("extracts events from JSON FetchResult", () => {
      const adapter = makeAdapter();
      // Simulate what fetch() returns: an array of raw events
      const allEvents = fixtureJson._embedded?.events ?? [];
      const raw: FetchResult = {
        kind: "json",
        data: allEvents,
        url: "https://app.ticketmaster.com/discovery/v2/events.json",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      // 3 events total, but one is cancelled — parse filters it out
      expect(parsed.length).toBe(2);
    });

    it("filters out cancelled events", () => {
      const adapter = makeAdapter();
      const allEvents = fixtureJson._embedded?.events ?? [];
      const raw: FetchResult = {
        kind: "json",
        data: allEvents,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      const names = parsed.map((e) => e.name);
      expect(names).not.toContain("Devour the Day");
    });

    it("throws on non-JSON FetchResult", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "test",
        fetchedAt: new Date(),
      };

      expect(() => adapter.parse(raw)).toThrow("expects JSON");
    });

    it("returns empty array for unexpected format", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "json",
        data: "not an array",
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed).toEqual([]);
    });
  });

  describe("normalize()", () => {
    it("normalizes events into NormalizedEvent format", () => {
      const adapter = makeAdapter();
      const events = (fixtureJson._embedded?.events ?? []).filter(
        (e) => e.dates.status?.code !== "cancelled"
      ) as TicketmasterRawEvent[];

      const normalized = adapter.normalize(events);
      expect(normalized.length).toBe(2);

      const first = normalized[0];
      expect(first.sourceId).toBe("ticketmaster:G5vzZ4kD2mQoP");
      expect(first.sourceName).toBe("ticketmaster");
      expect(first.title).toBe("Nighthawk Radio with Special Guests");
      expect(first.artists).toEqual(["Nighthawk Radio"]);
      expect(first.venue.name).toBe("The Crocodile");
      expect(first.venue.city).toBe("Seattle");
      expect(first.venue.address).toBe("2505 1st Ave");
      expect(first.venue.latitude).toBeCloseTo(47.6131, 2);
      expect(first.venue.longitude).toBeCloseTo(-122.3474, 2);
      expect(first.eventDate).toBe("2026-04-18");
      expect(first.eventUrl).toBe(
        "https://www.ticketmaster.com/nighthawk-radio-with-special-guests-seattle-washington-04-18-2026/event/G5vzZ4kD2mQoP"
      );
    });

    it("extracts multiple artists from attractions", () => {
      const adapter = makeAdapter();
      const multiArtistEvent = (fixtureJson._embedded?.events ?? []).find(
        (e) => e.id === "Z7r9jZ1AdJ6xK"
      ) as TicketmasterRawEvent;

      const normalized = adapter.normalize([multiArtistEvent]);
      expect(normalized[0].artists).toEqual([
        "Glass Castles",
        "Lunar Moth",
        "Serif",
      ]);
    });

    it("picks the best image (non-fallback, widest)", () => {
      const adapter = makeAdapter();
      const event = (fixtureJson._embedded?.events ?? []).find(
        (e) => e.id === "G5vzZ4kD2mQoP"
      ) as TicketmasterRawEvent;

      const normalized = adapter.normalize([event]);
      expect(normalized[0].imageUrl).toBe(
        "https://s1.ticketm.net/dam/a/1a2/nighthawk-radio-16_9.jpg"
      );
    });

    it("uses info or pleaseNote for description", () => {
      const adapter = makeAdapter();
      // Create events with info/pleaseNote to test description extraction
      const withInfo: TicketmasterRawEvent = {
        id: "test-info",
        name: "Info Event",
        type: "event",
        url: "https://example.com",
        info: "All ages welcome. Doors at 7PM.",
        dates: { start: { localDate: "2026-06-01" } },
        _embedded: { venues: [{ id: "v1", name: "Test Venue" }] },
      };
      const withNote: TicketmasterRawEvent = {
        id: "test-note",
        name: "Note Event",
        type: "event",
        url: "https://example.com",
        pleaseNote: "This event is 21+.",
        dates: { start: { localDate: "2026-06-02" } },
        _embedded: { venues: [{ id: "v1", name: "Test Venue" }] },
      };

      const normalized = adapter.normalize([withInfo, withNote]);
      expect(normalized[0].description).toBe("All ages welcome. Doors at 7PM.");
      expect(normalized[1].description).toBe("This event is 21+.");
    });

    it("defaults city to Seattle when venue has no city", () => {
      const adapter = makeAdapter();
      const event: TicketmasterRawEvent = {
        id: "test-no-city",
        name: "Test Event",
        type: "event",
        url: "https://example.com",
        dates: {
          start: { localDate: "2026-06-01" },
          status: { code: "onsale" },
        },
        _embedded: {
          venues: [{ id: "v1", name: "Mystery Venue" }],
        },
      };

      const normalized = adapter.normalize([event]);
      expect(normalized[0].venue.city).toBe("Seattle");
    });
  });
});
