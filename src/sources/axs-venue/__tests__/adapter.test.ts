import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createAxsVenueAdapter } from "../adapter";
import type { FetchResult } from "../../types";
import type { AxsRawEvent } from "../types";

const fixtureHtml = readFileSync(
  join(__dirname, "fixtures", "showbox-events.html"),
  "utf-8"
);

function makeAdapter() {
  return createAxsVenueAdapter({
    name: "showbox",
    priority: 7,
    urls: ["https://www.showboxpresents.com/events"],
    city: "Seattle",
  });
}

describe("axs-venue adapter", () => {
  describe("parse()", () => {
    it("extracts events from HTML", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "https://www.showboxpresents.com/events",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed.length).toBe(20);
    });

    it("extracts title from h3 link", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      const first = parsed[0];
      expect(first.title).toBe("An Evening With Band of Horses");
    });

    it("extracts detail URL", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed[0].detailUrl).toContain("/events/detail/1286440");
    });

    it("extracts support acts from h4 tags", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      // First event: "and Sera Cahoone" → stripped to "Sera Cahoone"
      expect(parsed[0].supportActs).toContain("Sera Cahoone");
      // Second event: "with Princess Nokia" → stripped to "Princess Nokia"
      expect(parsed[1].supportActs).toContain("Princess Nokia");
    });

    it("extracts date string from span.date + span.time", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      // Should contain the date and show time
      expect(parsed[0].dateString).toMatch(/Sun, Mar 22, 2026/);
      expect(parsed[0].dateString).toMatch(/Show/);
      expect(parsed[0].dateString).toMatch(/8:00 PM/);
    });

    it("extracts venue name from span.venue", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed[0].venueName).toBe("The Showbox");
      // Second event is at Showbox SoDo
      expect(parsed[1].venueName).toBe("Showbox SoDo");
    });

    it("extracts AXS ticket URL", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed[0].ticketUrl).toContain("axs.com/events/1286440");
    });

    it("extracts image URL", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed[0].imageUrl).toContain("discovery-prod.axs.com");
    });

    it("extracts AXS event ID", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      expect(parsed[0].axsEventId).toBe("1286440");
    });

    it("throws on non-HTML FetchResult", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "json",
        data: {},
        url: "test",
        fetchedAt: new Date(),
      };

      expect(() => adapter.parse(raw)).toThrow("expects HTML");
    });
  });

  describe("normalize()", () => {
    it("normalizes parsed events into NormalizedEvent format", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      const normalized = adapter.normalize(parsed);

      expect(normalized.length).toBeGreaterThan(0);

      const first = normalized[0];
      expect(first.sourceId).toMatch(/^showbox:/);
      expect(first.sourceName).toBe("showbox");
      expect(first.title).toBe("An Evening With Band of Horses");
      expect(first.artists).toContain("An Evening With Band of Horses");
      expect(first.artists).toContain("Sera Cahoone");
      expect(first.venue.name).toBe("The Showbox");
      expect(first.venue.city).toBe("Seattle");
      expect(first.eventDate).toBe("2026-03-22");
    });

    it("includes support acts in artists list", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      const normalized = adapter.normalize(parsed);

      // Second event: Ashnikko with Princess Nokia
      const ashnikko = normalized.find((e) => e.title === "Ashnikko");
      expect(ashnikko).toBeDefined();
      expect(ashnikko!.artists).toContain("Ashnikko");
      expect(ashnikko!.artists).toContain("Princess Nokia");
    });

    it("uses ticket URL as eventUrl when available", () => {
      const adapter = makeAdapter();
      const raw: FetchResult = {
        kind: "html",
        body: fixtureHtml,
        url: "test",
        fetchedAt: new Date(),
      };

      const parsed = adapter.parse(raw);
      const normalized = adapter.normalize(parsed);

      expect(normalized[0].eventUrl).toContain("axs.com/events/");
    });

    it("skips events with unparseable dates", () => {
      const adapter = makeAdapter();
      const badEvent: AxsRawEvent = {
        title: "Bad Event",
        detailUrl: "/events/detail/999",
        supportActs: [],
        dateString: "not a real date",
        venueName: "Test",
      };

      const normalized = adapter.normalize([badEvent]);
      expect(normalized.length).toBe(0);
    });
  });
});
