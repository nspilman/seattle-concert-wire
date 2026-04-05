import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createChopSueyAdapter, extractArtists } from "../adapter";
import type { FetchResult } from "../../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "calendar.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://chopsuey.com/calendar/",
    fetchedAt: new Date("2026-03-23T12:00:00Z"),
  };
}

describe("Chop Suey adapter", () => {
  const adapter = createChopSueyAdapter();

  describe("metadata", () => {
    it("has the correct name", () => {
      expect(adapter.name).toBe("chop-suey");
    });

    it("has priority 7 (venue-direct)", () => {
      expect(adapter.priority).toBe(7);
    });

    it("has a scrape fetch config", () => {
      expect(adapter.fetchConfig.kind).toBe("scrape");
    });
  });

  describe("parse()", () => {
    it("extracts all events from the calendar list", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events).toHaveLength(4);
    });

    it("extracts event titles", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].title).toBe("Indie Night with The Shins");
      expect(events[1].title).toBe(
        "Punk Showcase: Bad Brains, Minor Threat, Fugazi"
      );
      expect(events[2].title).toBe("DJ Night");
      expect(events[3].title).toBe(
        "NW Presents: Death Cab for Cutie w/ Postal Service"
      );
    });

    it("extracts event dates", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].date).toBe("Saturday, April 12, 2026");
      expect(events[1].date).toBe("Friday, April 18, 2026");
      expect(events[2].date).toBe("Saturday, May 3, 2026");
    });

    it("extracts URL and slug from event links", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].url).toBe(
        "https://chopsuey.com/tm-event/indie-night-april/"
      );
      expect(events[0].slug).toBe("indie-night-april");
      expect(events[1].slug).toBe("punk-showcase");
    });

    it("extracts image URLs when present", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].imageUrl).toContain("indie-night.jpg");
      expect(events[2].imageUrl).toBeUndefined(); // DJ Night has no image
    });

    it("extracts show time from popup dialogs", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].showTime).toBe("8:00 PM");
      expect(events[1].showTime).toBe("9:00 PM");
      expect(events[2].showTime).toBe("10:00 PM");
    });

    it("extracts doors time from popup dialogs", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].doorsTime).toBe("7:00 PM");
      expect(events[1].doorsTime).toBe("8:00 PM");
      expect(events[2].doorsTime).toBeUndefined(); // DJ Night has no doors time
    });

    it("extracts supporting acts from popup dialogs", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].supportingActs).toEqual(["The Shins", "Broken Bells"]);
      expect(events[1].supportingActs).toEqual([
        "Bad Brains",
        "Minor Threat",
        "Fugazi",
      ]);
      expect(events[2].supportingActs).toEqual([]); // DJ Night has no acts
    });

    it("extracts ticket status from popup dialogs", () => {
      const events = adapter.parse(makeFetchResult(fixtureHtml));
      expect(events[0].ticketStatus).toBe("onsale");
      expect(events[1].ticketStatus).toBe("onsale");
      expect(events[2].ticketStatus).toBeUndefined(); // no buy button
      expect(events[3].ticketStatus).toBe("soldout");
    });

    it("throws on non-HTML FetchResult", () => {
      const jsonResult: FetchResult = {
        kind: "json",
        data: {},
        url: "https://chopsuey.com/calendar/",
        fetchedAt: new Date(),
      };
      expect(() => adapter.parse(jsonResult)).toThrow(
        'Chop Suey adapter expects HTML FetchResult, got "json"'
      );
    });

    it("returns empty array for empty HTML page", () => {
      const html = "<html><body></body></html>";
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("returns empty array for page with no event containers", () => {
      const html = `
        <html><body>
          <div class="tw-plugin-calendar-list">
            <p>No upcoming events</p>
          </div>
        </body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("skips events without a title", () => {
      const html = `
        <html><body>
          <div class="tw-plugin-calendar-list">
            <div class="tw-cal-event">
              <div class="tw-name"><a href="/tm-event/test/"></a></div>
              <div class="tw-event-date">Saturday, April 12, 2026</div>
            </div>
          </div>
        </body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });

    it("skips events without a date", () => {
      const html = `
        <html><body>
          <div class="tw-plugin-calendar-list">
            <div class="tw-cal-event">
              <div class="tw-name"><a href="/tm-event/test/">Test Event</a></div>
              <div class="tw-event-date"></div>
            </div>
          </div>
        </body></html>
      `;
      const events = adapter.parse(makeFetchResult(html));
      expect(events).toEqual([]);
    });
  });

  describe("normalize()", () => {
    it("normalizes all parsed events", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized).toHaveLength(4);
    });

    it("sets correct source metadata", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      const first = normalized[0];
      expect(first.sourceName).toBe("chop-suey");
      expect(first.sourceId).toMatch(/^chop-suey:/);
    });

    it("generates source ID from URL slug", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].sourceId).toBe("chop-suey:indie-night-april");
      expect(normalized[1].sourceId).toBe("chop-suey:punk-showcase");
    });

    it("extracts event date in YYYY-MM-DD format", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventDate).toBe("2026-04-12");
      expect(normalized[1].eventDate).toBe("2026-04-18");
      expect(normalized[2].eventDate).toBe("2026-05-03");
    });

    it("builds ISO start time from show time", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].startTime).toBe("2026-04-12T20:00:00");
      expect(normalized[1].startTime).toBe("2026-04-18T21:00:00");
      expect(normalized[2].startTime).toBe("2026-05-03T22:00:00");
    });

    it("sets venue info", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].venue).toEqual({
        name: "Chop Suey",
        city: "Seattle",
        address: "1325 E Madison St, Seattle, WA 98122",
      });
    });

    it("extracts artists from title with 'with' pattern and merges supporting acts", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Indie Night with The Shins" + supporting acts ["The Shins", "Broken Bells"]
      // "The Shins" appears in both title split and supporting acts, should be deduped
      expect(normalized[0].artists).toEqual([
        "Indie Night",
        "The Shins",
        "Broken Bells",
      ]);
    });

    it("extracts artists from comma-separated titles", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "Punk Showcase: Bad Brains, Minor Threat, Fugazi"
      // After stripping "Punk Showcase:", we get comma-separated artists
      // Supporting acts are the same, so deduped
      const punk = normalized[1];
      expect(punk.artists).toContain("Bad Brains");
      expect(punk.artists).toContain("Minor Threat");
      expect(punk.artists).toContain("Fugazi");
    });

    it("strips 'Presents:' prefix from artist extraction", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "NW Presents: Death Cab for Cutie w/ Postal Service"
      const nw = normalized[3];
      expect(nw.artists).toContain("Death Cab for Cutie");
      expect(nw.artists).toContain("Postal Service");
    });

    it("uses full title as artist when no splitting is needed", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      // "DJ Night" - no split needed
      expect(normalized[2].artists).toEqual(["DJ Night"]);
    });

    it("sets eventUrl from parsed URL", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].eventUrl).toBe(
        "https://chopsuey.com/tm-event/indie-night-april/"
      );
    });

    it("sets imageUrl when present", () => {
      const raw = adapter.parse(makeFetchResult(fixtureHtml));
      const normalized = adapter.normalize(raw);
      expect(normalized[0].imageUrl).toContain("indie-night.jpg");
      expect(normalized[2].imageUrl).toBeUndefined(); // DJ Night has no image
    });

    it("skips events with unparseable dates", () => {
      const normalized = adapter.normalize([
        {
          title: "Bad Date Event",
          date: "not a real date",
          supportingActs: [],
        },
      ]);
      expect(normalized).toHaveLength(0);
    });

    it("generates slug-based sourceId when no URL slug exists", () => {
      const normalized = adapter.normalize([
        {
          title: "Mystery Show",
          date: "Saturday, June 1, 2026",
          supportingActs: [],
        },
      ]);
      expect(normalized[0].sourceId).toBe("chop-suey:mystery-show");
    });
  });

  describe("extractArtists()", () => {
    it("splits on 'with'", () => {
      expect(extractArtists("Band A with Band B")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("splits on 'w/'", () => {
      expect(extractArtists("Band A w/ Band B")).toEqual([
        "Band A",
        "Band B",
      ]);
    });

    it("splits on commas", () => {
      expect(extractArtists("Band A, Band B, Band C")).toEqual([
        "Band A",
        "Band B",
        "Band C",
      ]);
    });

    it("strips Presents: prefix", () => {
      expect(extractArtists("KEXP Presents: Fleet Foxes")).toEqual([
        "Fleet Foxes",
      ]);
    });

    it("handles combined patterns", () => {
      expect(
        extractArtists("Artist1 with Artist2, Artist3")
      ).toEqual(["Artist1", "Artist2", "Artist3"]);
    });

    it("merges supporting acts without duplicates", () => {
      expect(
        extractArtists("Headliner with Opener", ["Opener", "Special Guest"])
      ).toEqual(["Headliner", "Opener", "Special Guest"]);
    });

    it("returns title as single artist when no pattern matches", () => {
      expect(extractArtists("Single Artist Name")).toEqual([
        "Single Artist Name",
      ]);
    });
  });

  describe("custom config", () => {
    it("allows overriding adapter name", () => {
      const custom = createChopSueyAdapter({
        name: "custom-chop-suey",
        priority: 3,
        url: "https://example.com/calendar/",
        city: "Portland",
        address: "123 Main St",
      });
      expect(custom.name).toBe("custom-chop-suey");
      expect(custom.priority).toBe(3);
    });
  });
});
