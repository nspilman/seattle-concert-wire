import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  createTixrAdapter,
  extractArtists,
  type TixrVenueConfig,
} from "../adapter";
import type { TixrRawEvent } from "../types";
import type { FetchResult } from "../../types";

// ──── Test Config ────

const TEST_CONFIG: TixrVenueConfig = {
  name: "test-venue",
  groupId: 748,
  cpk: "MTU1OQ==",
  origin: "https://testvenue.com",
  referer: "https://testvenue.com/events/",
  venueName: "Test Venue",
  venueAddress: "123 Test St, Seattle, WA 98101",
  city: "Seattle",
  priority: 5,
};

// ──── Fixtures ────

function makeRawEvent(overrides: Partial<TixrRawEvent> = {}): TixrRawEvent {
  return {
    id: 10001,
    headline: "The Shins",
    name: "The Shins at Test Venue",
    description: "<p>An evening of <strong>indie rock</strong>.</p>",
    start_date: 1711929600000, // 2024-04-01T00:00:00Z
    end_date: 1711940400000,
    doors_open_date: 1711926000000,
    age_restriction: 21,
    status: "PUBLISHED",
    category: "MusicEvent",
    url: "https://www.tixr.com/groups/testvenue/events/the-shins-10001",
    short_url: "https://tixr.co/abc",
    flyer_url: "https://cdn.tixr.com/flyers/shins.jpg",
    mobile_image_url: "https://cdn.tixr.com/mobile/shins.jpg",
    venue: {
      name: "Test Venue",
      address: "123 Test St",
      city: "Seattle",
      state: "WA",
      zip: "98101",
      timezone: "America/Los_Angeles",
    },
    group: { id: 748, name: "Test Venue", subdomain: "testvenue" },
    sales: [
      { name: "General Admission", current_price: 25.0, state: "active" },
      { name: "VIP", current_price: 50.0, state: "active" },
    ],
    media: [],
    lineups: [],
    keywords: "indie,rock",
    ...overrides,
  };
}

function makeJsonFetchResult(events: TixrRawEvent[]): FetchResult {
  return {
    kind: "json",
    data: events,
    url: "https://www.tixr.com/v1/groups/748/events?cpk=MTU1OQ%3D%3D",
    fetchedAt: new Date("2024-04-01T00:00:00Z"),
  };
}

// ──── Mock global fetch ────

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

// ──── Mock logger ────

vi.mock("../../../utils/logger", () => ({
  createLogger: () => ({
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  }),
}));

// ──── Tests ────

describe("Tixr adapter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ──── Adapter creation ────

  describe("createTixrAdapter", () => {
    it("returns an adapter with the correct name", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      expect(adapter.name).toBe("test-venue");
    });

    it("returns an adapter with the configured priority", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      expect(adapter.priority).toBe(5);
    });

    it("defaults priority to 5 when not configured", () => {
      const { priority: _, ...configWithoutPriority } = TEST_CONFIG;
      const adapter = createTixrAdapter(configWithoutPriority as TixrVenueConfig);
      expect(adapter.priority).toBe(5);
    });

    it("has a fetchConfig with kind api", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      expect(adapter.fetchConfig.kind).toBe("api");
    });

    it("has fetchConfig with auth none", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const apiConfig = adapter.fetchConfig as { kind: "api"; auth: { kind: string } };
      expect(apiConfig.auth.kind).toBe("none");
    });
  });

  // ──── fetch() ────

  describe("fetch()", () => {
    it("calls global fetch with the correct URL", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      await adapter.fetch();

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url] = mockFetch.mock.calls[0];
      expect(url).toContain("/v1/groups/748/events");
      expect(url).toContain("cpk=MTU1OQ%3D%3D");
    });

    it("sends required DataDome bypass headers", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      await adapter.fetch();

      const [, opts] = mockFetch.mock.calls[0];
      const headers = opts.headers;
      expect(headers["Origin"]).toBe("https://testvenue.com");
      expect(headers["Referer"]).toBe("https://testvenue.com/events/");
      expect(headers["X-Requested-With"]).toBe("XMLHttpRequest");
      expect(headers["sec-ch-ua"]).toBe('"Chromium";v="143"');
      expect(headers["sec-fetch-mode"]).toBe("cors");
      expect(headers["sec-fetch-site"]).toBe("cross-site");
    });

    it("returns a json FetchResult on success", async () => {
      const events = [makeRawEvent()];
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(events),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      const result = await adapter.fetch();

      expect(result.kind).toBe("json");
      expect(result.data).toEqual(events);
    });

    it("throws on non-ok response", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: "Forbidden",
        text: () => Promise.resolve("DataDome blocked"),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      await expect(adapter.fetch()).rejects.toThrow("Tixr API returned 403");
    });

    it("uses the correct origin/referer from config", async () => {
      const customConfig: TixrVenueConfig = {
        ...TEST_CONFIG,
        origin: "https://custom.venue.com",
        referer: "https://custom.venue.com/shows/",
      };

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([]),
      });

      const adapter = createTixrAdapter(customConfig);
      await adapter.fetch();

      const [, opts] = mockFetch.mock.calls[0];
      expect(opts.headers["Origin"]).toBe("https://custom.venue.com");
      expect(opts.headers["Referer"]).toBe("https://custom.venue.com/shows/");
    });
  });

  // ──── parse() ────

  describe("parse()", () => {
    it("returns events from a valid JSON array", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const raw = makeJsonFetchResult([makeRawEvent()]);

      const parsed = adapter.parse(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe(10001);
    });

    it("filters out PrivateEvent category", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const events = [
        makeRawEvent({ id: 1, category: "MusicEvent" }),
        makeRawEvent({ id: 2, category: "PrivateEvent" }),
        makeRawEvent({ id: 3, category: "MusicEvent" }),
      ];
      const raw = makeJsonFetchResult(events);

      const parsed = adapter.parse(raw);
      expect(parsed).toHaveLength(2);
      expect(parsed.map((e) => e.id)).toEqual([1, 3]);
    });

    it("filters out events with null start_date", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const events = [
        makeRawEvent({ id: 1 }),
        makeRawEvent({ id: 2, start_date: null }),
      ];
      const raw = makeJsonFetchResult(events);

      const parsed = adapter.parse(raw);
      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe(1);
    });

    it("throws on non-JSON FetchResult", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const htmlResult: FetchResult = {
        kind: "html",
        body: "<html></html>",
        url: "https://example.com",
        fetchedAt: new Date(),
      };

      expect(() => adapter.parse(htmlResult)).toThrow(
        'Tixr adapter expects JSON FetchResult, got "html"'
      );
    });

    it("returns empty array for non-array JSON data", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const raw: FetchResult = {
        kind: "json",
        data: { error: "not an array" },
        url: "https://example.com",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed).toEqual([]);
    });

    it("handles empty events array", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const raw = makeJsonFetchResult([]);

      const parsed = adapter.parse(raw);
      expect(parsed).toEqual([]);
    });
  });

  // ──── normalize() ────

  describe("normalize()", () => {
    it("produces correct sourceId format", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const events = [makeRawEvent({ id: 42 })];

      const normalized = adapter.normalize(events);
      expect(normalized[0].sourceId).toBe("test-venue:42");
    });

    it("sets sourceName to the config name", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([makeRawEvent()]);

      expect(normalized[0].sourceName).toBe("test-venue");
    });

    it("uses headline as title", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ headline: "Big Band Night" }),
      ]);

      expect(normalized[0].title).toBe("Big Band Night");
    });

    it("falls back to name when headline is empty", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ headline: "", name: "Fallback Name" }),
      ]);

      expect(normalized[0].title).toBe("Fallback Name");
    });

    it("converts epoch ms start_date to YYYY-MM-DD eventDate", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      // 2024-04-01 00:00:00 UTC = 2024-03-31 in Pacific time
      const epochMs = Date.UTC(2024, 3, 1, 0, 0, 0);
      const normalized = adapter.normalize([
        makeRawEvent({ start_date: epochMs }),
      ]);

      // Should be March 31 in Pacific time (UTC-7 for PDT)
      expect(normalized[0].eventDate).toBe("2024-03-31");
    });

    it("converts epoch ms to local ISO datetime for startTime", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const epochMs = Date.UTC(2024, 3, 1, 3, 0, 0); // Apr 1 03:00 UTC = Mar 31 20:00 PDT
      const normalized = adapter.normalize([
        makeRawEvent({ start_date: epochMs }),
      ]);

      expect(normalized[0].startTime).toContain("2024-03-31T20:00:00");
    });

    it("uses event venue name when available", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          venue: {
            name: "Custom Stage",
            city: "Seattle",
            timezone: "America/Los_Angeles",
          },
        }),
      ]);

      expect(normalized[0].venue.name).toBe("Custom Stage");
    });

    it("falls back to config venueName when event venue has no name", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          venue: {
            name: "",
            city: "Seattle",
            timezone: "America/Los_Angeles",
          },
        }),
      ]);

      expect(normalized[0].venue.name).toBe("Test Venue");
    });

    it("uses config city and address for venue", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([makeRawEvent()]);

      expect(normalized[0].venue.city).toBe("Seattle");
      expect(normalized[0].venue.address).toBe(
        "123 Test St, Seattle, WA 98101"
      );
    });

    it("sets eventUrl from the event url field", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          url: "https://www.tixr.com/groups/test/events/show-123",
        }),
      ]);

      expect(normalized[0].eventUrl).toBe(
        "https://www.tixr.com/groups/test/events/show-123"
      );
    });

    it("uses flyer_url as imageUrl", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ flyer_url: "https://cdn.tixr.com/poster.jpg" }),
      ]);

      expect(normalized[0].imageUrl).toBe("https://cdn.tixr.com/poster.jpg");
    });

    it("sets imageUrl to undefined when flyer_url is absent", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ flyer_url: undefined }),
      ]);

      expect(normalized[0].imageUrl).toBeUndefined();
    });

    it("strips HTML from description", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          description: "<p>Hello <strong>world</strong>!</p>",
        }),
      ]);

      expect(normalized[0].description).toContain("Hello world!");
      expect(normalized[0].description).not.toContain("<p>");
      expect(normalized[0].description).not.toContain("<strong>");
    });

    it("includes lowest price in description", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          sales: [
            { name: "GA", current_price: 15.0, state: "active" },
            { name: "VIP", current_price: 45.0, state: "active" },
          ],
        }),
      ]);

      expect(normalized[0].description).toContain("Price: $15.00");
    });

    it("includes age restriction in description", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ age_restriction: 21 }),
      ]);

      expect(normalized[0].description).toContain("Ages: 21+");
    });

    it("skips events with null start_date in normalize", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({ start_date: null }),
      ]);

      expect(normalized).toHaveLength(0);
    });

    it("uses default timezone when venue timezone is missing", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const epochMs = Date.UTC(2024, 6, 4, 22, 0, 0); // Jul 4 22:00 UTC = Jul 4 15:00 PDT
      const normalized = adapter.normalize([
        makeRawEvent({
          start_date: epochMs,
          venue: { name: "No TZ Venue" },
        }),
      ]);

      expect(normalized[0].eventDate).toBe("2024-07-04");
    });

    it("handles events with no sales data", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([makeRawEvent({ sales: [] })]);

      expect(normalized[0].description).not.toContain("Price:");
    });

    it("handles events with zero-price sales", () => {
      const adapter = createTixrAdapter(TEST_CONFIG);
      const normalized = adapter.normalize([
        makeRawEvent({
          sales: [{ name: "Free", current_price: 0, state: "active" }],
        }),
      ]);

      expect(normalized[0].description).not.toContain("Price:");
    });
  });

  // ──── extractArtists() ────

  describe("extractArtists()", () => {
    it("returns single artist from simple headline", () => {
      expect(extractArtists("The Shins")).toEqual(["The Shins"]);
    });

    it('splits on "with"', () => {
      expect(extractArtists("The Shins with Broken Bells")).toEqual([
        "The Shins",
        "Broken Bells",
      ]);
    });

    it('splits on "w/"', () => {
      expect(extractArtists("Big Thief w/ Adrianne Lenker")).toEqual([
        "Big Thief",
        "Adrianne Lenker",
      ]);
    });

    it('splits on "+"', () => {
      expect(extractArtists("Band A + Band B")).toEqual(["Band A", "Band B"]);
    });

    it("splits on commas", () => {
      expect(extractArtists("Band A, Band B, Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("handles combined separators", () => {
      expect(
        extractArtists("Headliner with Support1, Support2 + Support3")
      ).toEqual(["Headliner", "Support1", "Support2", "Support3"]);
    });

    it("returns empty array for empty string", () => {
      expect(extractArtists("")).toEqual([]);
    });

    it("trims whitespace from artist names", () => {
      expect(extractArtists("  Band A  +  Band B  ")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("handles case insensitive 'WITH'", () => {
      expect(extractArtists("Headliner WITH Support")).toEqual([
        "Headliner",
        "Support",
      ]);
    });
  });

  // ──── Full pipeline ────

  describe("full pipeline (fetch -> parse -> normalize)", () => {
    it("processes a typical event through the full pipeline", async () => {
      const rawEvents = [
        makeRawEvent({
          id: 99,
          headline: "Khruangbin with Vieux Farka Toure",
          description: "<p>World music night</p>",
          flyer_url: "https://cdn.tixr.com/khruangbin.jpg",
          sales: [{ name: "GA", current_price: 35.0, state: "active" }],
        }),
      ];

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(rawEvents),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      const fetchResult = await adapter.fetch();
      const parsed = adapter.parse(fetchResult);
      const normalized = adapter.normalize(parsed);

      expect(normalized).toHaveLength(1);
      expect(normalized[0].sourceId).toBe("test-venue:99");
      expect(normalized[0].artists).toEqual([
        "Khruangbin",
        "Vieux Farka Toure",
      ]);
      expect(normalized[0].imageUrl).toBe("https://cdn.tixr.com/khruangbin.jpg");
      expect(normalized[0].description).toContain("World music night");
      expect(normalized[0].description).toContain("Price: $35.00");
    });

    it("filters private events during parse step", async () => {
      const rawEvents = [
        makeRawEvent({ id: 1, category: "MusicEvent" }),
        makeRawEvent({ id: 2, category: "PrivateEvent" }),
      ];

      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(rawEvents),
      });

      const adapter = createTixrAdapter(TEST_CONFIG);
      const fetchResult = await adapter.fetch();
      const parsed = adapter.parse(fetchResult);

      expect(parsed).toHaveLength(1);
      expect(parsed[0].id).toBe(1);
    });
  });
});
