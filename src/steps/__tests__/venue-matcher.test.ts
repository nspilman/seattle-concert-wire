import { describe, it, expect } from "vitest";
import {
  canonicalizeVenueName,
  resolveVenues,
} from "../venue-matcher";

describe("canonicalizeVenueName", () => {
  it("should lowercase", () => {
    expect(canonicalizeVenueName("The Showbox")).toBe("showbox");
  });

  it("should trim whitespace", () => {
    expect(canonicalizeVenueName("  The Crocodile  ")).toBe("crocodile");
  });

  it("should strip leading 'the'", () => {
    expect(canonicalizeVenueName("The Crocodile")).toBe("crocodile");
    expect(canonicalizeVenueName("the moore theatre")).toBe("moore theatre");
  });

  it("should resolve 'Showbox at the Market' to 'The Showbox' via alias", () => {
    expect(canonicalizeVenueName("Showbox at the Market")).toBe("showbox");
  });

  it("should not strip 'the' from the middle of non-aliased names", () => {
    expect(canonicalizeVenueName("Cafe at the Park")).toBe(
      "cafe at the park"
    );
  });

  it("should strip trailing location qualifiers after dash", () => {
    expect(canonicalizeVenueName("The Crocodile - Old Location")).toBe(
      "crocodile"
    );
    expect(canonicalizeVenueName("The Crocodile - Seattle")).toBe("crocodile");
    expect(canonicalizeVenueName("Neumos - Capitol Hill")).toBe("neumos");
  });

  it("should normalize unicode accents to ASCII", () => {
    expect(canonicalizeVenueName("Café Racer")).toBe("cafe racer");
    expect(canonicalizeVenueName("Théâtre du Soleil")).toBe("theatre du soleil");
  });

  it("should handle special characters", () => {
    expect(canonicalizeVenueName("Lo-Fi Performance Gallery")).toBe(
      "lo fi performance gallery"
    );
    expect(canonicalizeVenueName("Nectar's")).toBe("nectars");
  });

  it("should collapse whitespace and hyphens", () => {
    expect(canonicalizeVenueName("The   Vera   Project")).toBe("vera project");
  });

  it("should return empty string for garbage input", () => {
    expect(canonicalizeVenueName("---")).toBe("");
    expect(canonicalizeVenueName("$$$")).toBe("");
  });

  it("should handle already-lowercase names", () => {
    expect(canonicalizeVenueName("neumos")).toBe("neumos");
  });
});

describe("resolveVenues", () => {
  it("should return all unique venues when no duplicates exist", () => {
    const result = resolveVenues([
      { name: "The Crocodile", city: "Seattle" },
      { name: "Neumos", city: "Seattle" },
      { name: "The Showbox", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(3);
    expect(result.exactMatches).toBe(0);
    expect(result.fuzzyMatches).toBe(0);
  });

  it("should dedup exact canonical match within same city", () => {
    const result = resolveVenues([
      { name: "The Crocodile", city: "Seattle" },
      { name: "the crocodile", city: "Seattle" },
      { name: "Crocodile", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(2);
    expect(result.canonicalVenues).toEqual([
      { name: "The Crocodile", city: "Seattle" },
    ]);
  });

  it("should merge 'The Crocodile' and 'The Crocodile - Old Location'", () => {
    const result = resolveVenues([
      { name: "The Crocodile", city: "Seattle" },
      { name: "The Crocodile - Old Location", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(1);
    expect(result.canonicalVenues).toEqual([
      { name: "The Crocodile", city: "Seattle" },
    ]);
  });

  it("should merge 'Showbox at the Market' into 'The Showbox' but keep 'Showbox SoDo' separate", () => {
    const result = resolveVenues([
      { name: "The Showbox", city: "Seattle" },
      { name: "Showbox at the Market", city: "Seattle" },
      { name: "Showbox SoDo", city: "Seattle" },
    ]);

    // Showbox at the Market is an alias for The Showbox; SoDo is separate
    expect(result.uniqueCount).toBe(2);
    expect(result.exactMatches).toBe(1);
  });

  it("should keep same-name venues in different cities separate", () => {
    const result = resolveVenues([
      { name: "The Fillmore", city: "San Francisco" },
      { name: "The Fillmore", city: "Philadelphia" },
    ]);

    expect(result.uniqueCount).toBe(2);
    expect(result.exactMatches).toBe(0);
  });

  it("should dedup same venue with case-different city names", () => {
    const result = resolveVenues([
      { name: "The Crocodile", city: "Seattle" },
      { name: "The Crocodile", city: "seattle" },
    ]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(1);
  });

  it("should fuzzy match near-typos for long-enough venue names", () => {
    const result = resolveVenues([
      { name: "Neumos Crystal Ball", city: "Seattle" },
      { name: "Neumos Crystall Ball", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(1);
    expect(result.fuzzyMatches).toBe(1);

    const fuzzyRes = result.resolutions.find((r) => r.matchMethod === "fuzzy");
    expect(fuzzyRes).toBeDefined();
    expect(fuzzyRes!.matchedTo).toBe("Neumos Crystal Ball");
    expect(fuzzyRes!.similarity).toBeGreaterThan(0.85);
  });

  it("should NOT fuzzy match short venue names", () => {
    const result = resolveVenues([
      { name: "SOhO", city: "Santa Barbara" },
      { name: "SoHo", city: "Santa Barbara" },
    ]);

    // "soho" is only 4 chars — too short for fuzzy
    expect(result.uniqueCount).toBe(1);
    // These should exact match since they canonicalize the same
    expect(result.exactMatches).toBe(1);
  });

  it("should NOT fuzzy match venues in different cities even if names are similar", () => {
    const result = resolveVenues([
      { name: "Neumos Crystal Ball", city: "Seattle" },
      { name: "Neumos Crystall Ball", city: "Portland" },
    ]);

    expect(result.uniqueCount).toBe(2);
    expect(result.fuzzyMatches).toBe(0);
  });

  it("should skip venue names that canonicalize to empty", () => {
    const result = resolveVenues([
      { name: "The Crocodile", city: "Seattle" },
      { name: "---", city: "Seattle" },
      { name: "Neumos", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(2);
    expect(result.resolutions).toHaveLength(2);
  });

  it("should handle empty input", () => {
    const result = resolveVenues([]);

    expect(result.uniqueCount).toBe(0);
    expect(result.totalRaw).toBe(0);
    expect(result.canonicalVenues).toEqual([]);
  });

  it("should preserve first-seen raw name as canonical display", () => {
    const result = resolveVenues([
      { name: "the crocodile", city: "Seattle" },
      { name: "The Crocodile", city: "Seattle" },
    ]);

    expect(result.uniqueCount).toBe(1);
    expect(result.canonicalVenues).toEqual([
      { name: "the crocodile", city: "Seattle" },
    ]);
  });

  it("should handle a realistic multi-source scenario", () => {
    const result = resolveVenues([
      // Source 1 (Songkick)
      { name: "The Crocodile", city: "Seattle" },
      { name: "Showbox SoDo", city: "Seattle" },
      { name: "The Showbox", city: "Seattle" },
      { name: "The Crocodile - Old Location", city: "Seattle" },
      // Source 2 (Bandsintown) — same venues, different formatting
      { name: "the crocodile", city: "Seattle" },
      { name: "Showbox Sodo", city: "Seattle" },
      { name: "Showbox", city: "Seattle" },
    ]);

    // "The Crocodile", "The Crocodile - Old Location", "the crocodile" → 1
    // "Showbox SoDo", "Showbox Sodo" → 1
    // "The Showbox", "Showbox" → 1
    expect(result.uniqueCount).toBe(3);
  });

  it("should allow custom fuzzy threshold", () => {
    // With a very high threshold, a typo should NOT match
    const strict = resolveVenues(
      [
        { name: "Neumos Crystal Ball", city: "Seattle" },
        { name: "Neumos Crystall Ball", city: "Seattle" },
      ],
      { fuzzyThreshold: 0.99 }
    );
    expect(strict.uniqueCount).toBe(2);
    expect(strict.fuzzyMatches).toBe(0);

    // With a lower threshold, it should match
    const loose = resolveVenues(
      [
        { name: "Neumos Crystal Ball", city: "Seattle" },
        { name: "Neumos Crystall Ball", city: "Seattle" },
      ],
      { fuzzyThreshold: 0.8 }
    );
    expect(loose.uniqueCount).toBe(1);
    expect(loose.fuzzyMatches).toBe(1);
  });
});
