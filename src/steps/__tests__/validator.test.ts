import { describe, it, expect } from "vitest";
import { validateEvents } from "../validator";
import type { NormalizedEvent } from "../../sources/types";

function makeEvent(overrides: Partial<NormalizedEvent> = {}): NormalizedEvent {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return {
    sourceId: "test:1",
    sourceName: "test",
    title: "Test Event Title",
    artists: ["Artist One", "Artist Two"],
    venue: { name: "Test Venue", city: "Seattle" },
    eventDate: tomorrow.toISOString().slice(0, 10),
    startTime: undefined,
    eventUrl: "https://example.com/event",
    description: "A test event",
    imageUrl: "https://example.com/image.jpg",
    ...overrides,
  };
}

describe("validateEvents", () => {
  it("passes a valid event with no issues", () => {
    const result = validateEvents([makeEvent()]);
    expect(result.passed).toHaveLength(1);
    expect(result.dropped).toHaveLength(0);
    expect(result.warnings).toBe(0);
    expect(result.errors).toBe(0);
    expect(result.issues).toHaveLength(0);
  });

  it("handles empty input", () => {
    const result = validateEvents([]);
    expect(result.passed).toHaveLength(0);
    expect(result.dropped).toHaveLength(0);
  });

  // ── date-in-past (error) ──
  describe("date-in-past", () => {
    it("drops events with dates in the past", () => {
      const result = validateEvents([makeEvent({ eventDate: "2020-01-01" })]);
      expect(result.dropped).toHaveLength(1);
      expect(result.passed).toHaveLength(0);
      expect(result.errors).toBe(1);
      expect(result.issues[0].rule).toBe("date-in-past");
      expect(result.issues[0].severity).toBe("error");
    });

    it("keeps events with today's date", () => {
      const today = new Date().toISOString().slice(0, 10);
      const result = validateEvents([makeEvent({ eventDate: today })]);
      // Today is not "in the past"
      expect(result.passed).toHaveLength(1);
    });
  });

  // ── date-too-far-future (warning) ──
  describe("date-too-far-future", () => {
    it("warns on events more than 18 months out", () => {
      const result = validateEvents([makeEvent({ eventDate: "2030-01-01" })]);
      expect(result.passed).toHaveLength(1); // warning, not dropped
      expect(result.warnings).toBe(1);
      expect(result.issues[0].rule).toBe("date-too-far-future");
      expect(result.issues[0].severity).toBe("warning");
    });
  });

  // ── title-too-short (error) ──
  describe("title-too-short", () => {
    it("drops events with title less than 3 chars", () => {
      const result = validateEvents([makeEvent({ title: "AB" })]);
      expect(result.dropped).toHaveLength(1);
      expect(result.issues[0].rule).toBe("title-too-short");
    });

    it("drops events with empty title", () => {
      const result = validateEvents([makeEvent({ title: "" })]);
      expect(result.dropped).toHaveLength(1);
    });

    it("drops events with whitespace-only title", () => {
      const result = validateEvents([makeEvent({ title: "  " })]);
      expect(result.dropped).toHaveLength(1);
    });

    it("keeps events with exactly 3 chars", () => {
      const result = validateEvents([makeEvent({ title: "ABC" })]);
      expect(result.passed).toHaveLength(1);
    });
  });

  // ── title-too-long (warning) ──
  describe("title-too-long", () => {
    it("warns on titles over 200 chars", () => {
      const longTitle = "A".repeat(201);
      const result = validateEvents([makeEvent({ title: longTitle })]);
      expect(result.passed).toHaveLength(1);
      expect(result.warnings).toBe(1);
      expect(result.issues[0].rule).toBe("title-too-long");
    });

    it("does not warn on exactly 200 chars", () => {
      const title = "A".repeat(200);
      const result = validateEvents([makeEvent({ title })]);
      expect(result.issues).toHaveLength(0);
    });
  });

  // ── title-has-html (error) ──
  describe("title-has-html", () => {
    it.each(["<div>bad</div>", "<p>bad</p>", "test<br>thing", "<span>x</span>", '<a href="x">link</a>'])(
      "drops title containing %s",
      (title) => {
        const result = validateEvents([makeEvent({ title })]);
        expect(result.dropped).toHaveLength(1);
        expect(result.issues[0].rule).toBe("title-has-html");
      }
    );

    it("allows titles with angle brackets that aren't HTML tags", () => {
      const result = validateEvents([makeEvent({ title: "Band > Other Band" })]);
      expect(result.passed).toHaveLength(1);
    });
  });

  // ── url-malformed (warning) ──
  describe("url-malformed", () => {
    it("warns on malformed URLs", () => {
      const result = validateEvents([makeEvent({ eventUrl: "not-a-url" })]);
      expect(result.passed).toHaveLength(1);
      expect(result.warnings).toBe(1);
      expect(result.issues[0].rule).toBe("url-malformed");
    });

    it("does not warn on valid URLs", () => {
      const result = validateEvents([makeEvent({ eventUrl: "https://example.com/show" })]);
      expect(result.issues).toHaveLength(0);
    });

    it("does not warn when eventUrl is undefined", () => {
      const result = validateEvents([makeEvent({ eventUrl: undefined })]);
      expect(result.issues).toHaveLength(0);
    });
  });

  // ── duplicate-artists (warning) ──
  describe("duplicate-artists", () => {
    it("warns on duplicate artist names", () => {
      const result = validateEvents([
        makeEvent({ artists: ["Artist A", "Artist B", "Artist A"] }),
      ]);
      expect(result.passed).toHaveLength(1);
      expect(result.warnings).toBe(1);
      expect(result.issues[0].rule).toBe("duplicate-artists");
    });

    it("is case-insensitive", () => {
      const result = validateEvents([
        makeEvent({ artists: ["artist a", "Artist A"] }),
      ]);
      expect(result.warnings).toBe(1);
    });

    it("does not warn on unique artists", () => {
      const result = validateEvents([
        makeEvent({ artists: ["Artist A", "Artist B"] }),
      ]);
      expect(result.issues).toHaveLength(0);
    });
  });

  // ── artist-all-numeric (error) ──
  describe("artist-all-numeric", () => {
    it("drops events with purely numeric artist names", () => {
      const result = validateEvents([
        makeEvent({ artists: ["Real Artist", "12345"] }),
      ]);
      expect(result.dropped).toHaveLength(1);
      expect(result.issues[0].rule).toBe("artist-all-numeric");
    });

    it("keeps artists with mixed alphanumeric", () => {
      const result = validateEvents([
        makeEvent({ artists: ["Band123", "3 Doors Down"] }),
      ]);
      expect(result.passed).toHaveLength(1);
    });
  });

  // ── artist-matches-venue (warning) ──
  describe("artist-matches-venue", () => {
    it("warns when artist name matches venue name", () => {
      const result = validateEvents([
        makeEvent({
          artists: ["Real Artist", "Test Venue"],
          venue: { name: "Test Venue", city: "Seattle" },
        }),
      ]);
      expect(result.passed).toHaveLength(1);
      expect(result.warnings).toBe(1);
      expect(result.issues[0].rule).toBe("artist-matches-venue");
    });

    it("is case-insensitive", () => {
      const result = validateEvents([
        makeEvent({
          artists: ["test venue"],
          venue: { name: "Test Venue", city: "Seattle" },
        }),
      ]);
      expect(result.warnings).toBe(1);
    });

    it("does not warn when no artist matches venue", () => {
      const result = validateEvents([
        makeEvent({
          artists: ["Different Artist"],
          venue: { name: "Test Venue", city: "Seattle" },
        }),
      ]);
      expect(result.issues).toHaveLength(0);
    });
  });

  // ── Multiple issues ──
  describe("multiple issues", () => {
    it("accumulates multiple warnings on same event", () => {
      const result = validateEvents([
        makeEvent({
          title: "A".repeat(201), // title-too-long warning
          eventUrl: "bad-url",    // url-malformed warning
        }),
      ]);
      expect(result.passed).toHaveLength(1);
      expect(result.warnings).toBe(2);
      expect(result.issues).toHaveLength(2);
    });

    it("drops event if any rule produces an error, even with warnings", () => {
      const result = validateEvents([
        makeEvent({
          eventDate: "2020-01-01", // error
          eventUrl: "bad-url",     // warning
        }),
      ]);
      expect(result.dropped).toHaveLength(1);
      expect(result.passed).toHaveLength(0);
      expect(result.errors).toBeGreaterThanOrEqual(1);
    });

    it("processes multiple events independently", () => {
      const result = validateEvents([
        makeEvent({ title: "Good Event" }),
        makeEvent({ eventDate: "2020-01-01" }), // dropped
        makeEvent({ title: "Another Good One" }),
      ]);
      expect(result.passed).toHaveLength(2);
      expect(result.dropped).toHaveLength(1);
    });
  });
});
