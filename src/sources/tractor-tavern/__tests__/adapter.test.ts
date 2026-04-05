import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  createTractorTavernAdapter,
  parseArtists,
  parseDateTimeString,
} from "../adapter";
import type { FetchResult } from "../../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "calendar.html"),
  "utf-8"
);

function makeFetchResult(body: string): FetchResult {
  return {
    kind: "html",
    body,
    url: "https://www.tractortavern.com/calendar",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
}

// ─── parseArtists ───

describe("parseArtists", () => {
  it("splits on w/ and &", () => {
    expect(
      parseArtists("Hard Maybe w/ Left on Tenth & Mr. Vale's Math Class")
    ).toEqual(["Hard Maybe", "Left on Tenth", "Mr. Vale's Math Class"]);
  });

  it("splits comma-separated artists", () => {
    expect(
      parseArtists("The Lowdown Drifters, Ian Jones, Joel Gibson Jr.")
    ).toEqual(["The Lowdown Drifters", "Ian Jones", "Joel Gibson Jr."]);
  });

  it("strips SOLD OUT prefix", () => {
    expect(parseArtists("SOLD OUT! Corb Lund w/ Branson Anderson")).toEqual([
      "Corb Lund",
      "Branson Anderson",
    ]);
  });

  it("strips SECOND SHOW ADDED prefix", () => {
    expect(
      parseArtists("SECOND SHOW ADDED! Corb Lund at the Tractor")
    ).toEqual(["Corb Lund at the Tractor"]);
  });

  it("strips presenter prefix", () => {
    expect(
      parseArtists(
        "KEXP Presnts: Marissa Nadler w/ Anand Wilder (partially seated)"
      )
    ).toEqual(["Marissa Nadler", "Anand Wilder"]);
  });

  it('preserves "(of Band)" parentheticals', () => {
    expect(
      parseArtists(
        "Anna Moss (of Handmade Moments) w/ Laurie Shook & Sari Jordan"
      )
    ).toEqual(["Anna Moss (of Handmade Moments)", "Laurie Shook", "Sari Jordan"]);
  });

  it("handles simple single artist", () => {
    expect(parseArtists("Delicate Steve")).toEqual(["Delicate Steve"]);
  });
});

// ─── parseDateTimeString ───

describe("parseDateTimeString", () => {
  it("parses standard date/time", () => {
    const result = parseDateTimeString("Mar 22 @ 07:30 PM");
    expect(result.eventDate).toMatch(/^\d{4}-03-22$/);
    expect(result.startTime).toBeTruthy();
  });

  it("parses AM time", () => {
    const result = parseDateTimeString("Jan 15 @ 11:00 AM");
    expect(result.eventDate).toMatch(/^\d{4}-01-15$/);
    expect(result.startTime).toBeTruthy();
  });

  it("returns null for unparseable string", () => {
    const result = parseDateTimeString("TBD");
    expect(result.eventDate).toBeNull();
    expect(result.startTime).toBeNull();
  });

  it("returns null for empty string", () => {
    const result = parseDateTimeString("");
    expect(result.eventDate).toBeNull();
    expect(result.startTime).toBeNull();
  });
});

// ─── parse ───

describe("createTractorTavernAdapter - parse", () => {
  const adapter = createTractorTavernAdapter();

  it("has correct metadata", () => {
    expect(adapter.name).toBe("tractor-tavern");
    expect(adapter.priority).toBe(7);
    expect(adapter.fetchConfig.kind).toBe("scrape");
  });

  it("parses all events from fixture", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events).toHaveLength(10);
  });

  it("extracts title correctly", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].title).toBe(
      "Hard Maybe w/ Left on Tenth & Mr. Vale's Math Class"
    );
  });

  it("extracts date/time string", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].dateTimeString).toBe("Mar 22 @ 07:30 PM");
  });

  it("extracts price", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].price).toBe("$25.08");
  });

  it("extracts price range", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    const priceRangeEvent = events.find((e) =>
      e.title.includes("Larry and His Flask")
    );
    expect(priceRangeEvent?.price).toBe("$25.08 - $110.57");
  });

  it("extracts age restriction", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].ageRestriction).toBe("Age Limit: 21+");
  });

  it("extracts ticket URL", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].ticketUrl).toContain("ticketweb.com");
    expect(events[0].ticketUrl).toContain("14059634");
  });

  it("extracts TicketWeb event ID", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].ticketWebEventId).toBe("14059634");
  });

  it("extracts image URL when present", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    const imageEvent = events.find((e) =>
      e.title.includes("Delicate Steve")
    );
    expect(imageEvent?.imageUrl).toBe(
      "https://images.ticketweb.com/some-image.jpg"
    );
  });

  it("has undefined image when background-wrapper has no style", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    // Event 6 (SECOND SHOW ADDED! Corb Lund) has no background-image style
    expect(events[5].imageUrl).toBeUndefined();
  });

  it("extracts image from background-image style", () => {
    const events = adapter.parse(makeFetchResult(fixtureHtml));
    expect(events[0].imageUrl).toBe(
      "https://i.ticketweb.com/i/00/12/79/02/04_Edp.jpg?v=9"
    );
  });

  it("throws on non-HTML FetchResult", () => {
    expect(() =>
      adapter.parse({
        kind: "json",
        data: {},
        url: "http://example.com",
        fetchedAt: new Date(),
      })
    ).toThrow("expects HTML");
  });

  it("returns empty array for HTML with no events", () => {
    const events = adapter.parse(
      makeFetchResult("<html><body>No events</body></html>")
    );
    expect(events).toEqual([]);
  });
});

// ─── normalize ───

describe("createTractorTavernAdapter - normalize", () => {
  const adapter = createTractorTavernAdapter();

  it("normalizes all parseable events", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized.length).toBe(10);
  });

  it("sets correct source metadata", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].sourceName).toBe("tractor-tavern");
    expect(normalized[0].sourceId).toMatch(/^tractor-tavern:/);
  });

  it("sets venue info", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].venue.name).toBe("Tractor Tavern");
    expect(normalized[0].venue.city).toBe("Seattle");
  });

  it("extracts event date as ISO string", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].eventDate).toMatch(/^\d{4}-03-22$/);
  });

  it("extracts start time", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].startTime).toBeTruthy();
  });

  it("parses artists from title", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].artists).toEqual([
      "Hard Maybe",
      "Left on Tenth",
      "Mr. Vale's Math Class",
    ]);
  });

  it("strips SOLD OUT from artist names", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    const soldOut = normalized.find((e) => e.title.includes("SOLD OUT"));
    expect(soldOut?.artists).toEqual(["Corb Lund", "Branson Anderson"]);
  });

  it("includes price and age in description", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].description).toBe("$25.08 | Age Limit: 21+");
  });

  it("sets event URL to ticket URL", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].eventUrl).toContain("ticketweb.com");
  });

  it("includes image URL when available", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    const withImage = normalized.find((e) =>
      e.title.includes("Delicate Steve")
    );
    expect(withImage?.imageUrl).toBe(
      "https://images.ticketweb.com/some-image.jpg"
    );
  });

  it("uses ticketWebEventId in sourceId", () => {
    const raw = adapter.parse(makeFetchResult(fixtureHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized[0].sourceId).toBe("tractor-tavern:14059634");
  });

  it("skips events with unparseable dates", () => {
    const badHtml = `
      <div class="flexmedia--artistevents">
        <div class="flexmedia--artist__title">Mystery Show</div>
        <span class="timedview-cityheader">TBD</span>
        <a class="button" href="https://www.ticketweb.com/event/mystery/99999999">Tickets</a>
      </div>
    `;
    const raw = adapter.parse(makeFetchResult(badHtml));
    const normalized = adapter.normalize(raw);
    expect(normalized).toEqual([]);
  });
});
