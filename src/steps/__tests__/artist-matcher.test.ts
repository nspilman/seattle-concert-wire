import { describe, it, expect } from "vitest";
import {
  canonicalizeArtistName,
  levenshtein,
  similarity,
  resolveArtists,
} from "../artist-matcher";

describe("canonicalizeArtistName", () => {
  it("should lowercase", () => {
    expect(canonicalizeArtistName("Fleet Foxes")).toBe("fleet foxes");
  });

  it("should strip leading 'the'", () => {
    expect(canonicalizeArtistName("The Barr Brothers")).toBe("barr brothers");
    expect(canonicalizeArtistName("the nude party")).toBe("nude party");
  });

  it("should not strip 'the' from the middle of a name", () => {
    expect(canonicalizeArtistName("Cage the Elephant")).toBe(
      "cage the elephant"
    );
  });

  it("should strip trailing parenthetical qualifiers", () => {
    expect(canonicalizeArtistName("Angel Du$t (US)")).toBe("angel dut");
    expect(canonicalizeArtistName("Bonobo (DJ Set)")).toBe("bonobo");
    expect(canonicalizeArtistName("ODESZA (Live)")).toBe("odesza");
  });

  it("should normalize unicode accents to ASCII", () => {
    expect(canonicalizeArtistName("Café Tacvba")).toBe("cafe tacvba");
    expect(canonicalizeArtistName("Sigur Rós")).toBe("sigur ros");
  });

  it("should handle special characters", () => {
    expect(canonicalizeArtistName("Dream, Ivory")).toBe("dream ivory");
    expect(canonicalizeArtistName("AC/DC")).toBe("acdc");
  });

  it("should collapse whitespace and hyphens", () => {
    expect(canonicalizeArtistName("Mr.  Vale's   Math  Class")).toBe(
      "mr vales math class"
    );
    expect(canonicalizeArtistName("Tune-Yards")).toBe("tune yards");
  });

  it("should handle already-lowercase names", () => {
    expect(canonicalizeArtistName("mclusky")).toBe("mclusky");
    expect(canonicalizeArtistName("sessa")).toBe("sessa");
  });

  it("should return empty string for garbage input", () => {
    expect(canonicalizeArtistName("---")).toBe("");
    expect(canonicalizeArtistName("$$$")).toBe("");
  });

  it("should trim whitespace", () => {
    expect(canonicalizeArtistName("  Fleet Foxes  ")).toBe("fleet foxes");
  });
});

describe("levenshtein", () => {
  it("should return 0 for identical strings", () => {
    expect(levenshtein("hello", "hello")).toBe(0);
  });

  it("should return the length of the other string when one is empty", () => {
    expect(levenshtein("", "hello")).toBe(5);
    expect(levenshtein("hello", "")).toBe(5);
  });

  it("should compute correct edit distance", () => {
    expect(levenshtein("kitten", "sitting")).toBe(3);
    expect(levenshtein("saturday", "sunday")).toBe(3);
  });

  it("should handle single character difference", () => {
    expect(levenshtein("cat", "bat")).toBe(1);
    expect(levenshtein("cat", "cats")).toBe(1);
  });
});

describe("similarity", () => {
  it("should return 1.0 for identical strings", () => {
    expect(similarity("fleet foxes", "fleet foxes")).toBe(1.0);
  });

  it("should return 0.0 for completely different strings", () => {
    expect(similarity("abc", "xyz")).toBe(0.0);
  });

  it("should return a value between 0 and 1 for partial matches", () => {
    const s = similarity("fleet foxes", "fleet foxs");
    expect(s).toBeGreaterThan(0.8);
    expect(s).toBeLessThan(1.0);
  });

  it("should return 1.0 for two empty strings", () => {
    expect(similarity("", "")).toBe(1.0);
  });
});

describe("resolveArtists", () => {
  it("should return all unique artists when no duplicates exist", () => {
    const result = resolveArtists(["Fleet Foxes", "Beach House", "Band of Horses"]);

    expect(result.uniqueCount).toBe(3);
    expect(result.exactMatches).toBe(0);
    expect(result.fuzzyMatches).toBe(0);
    expect(result.canonicalArtists).toEqual([
      "Fleet Foxes",
      "Beach House",
      "Band of Horses",
    ]);
  });

  it("should dedup exact case variations", () => {
    const result = resolveArtists(["Fleet Foxes", "fleet foxes", "FLEET FOXES"]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(2);
    // First-seen name is preserved as the canonical display name
    expect(result.canonicalArtists).toEqual(["Fleet Foxes"]);
  });

  it("should dedup 'The' prefix variations", () => {
    const result = resolveArtists(["The Barr Brothers", "Barr Brothers"]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(1);
    // First-seen wins
    expect(result.canonicalArtists).toEqual(["The Barr Brothers"]);
  });

  it("should dedup punctuation variations", () => {
    const result = resolveArtists(["Dream, Ivory", "Dream Ivory"]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(1);
  });

  it("should dedup parenthetical qualifier variations", () => {
    const result = resolveArtists(["Angel Du$t (US)", "Angel Du$t"]);

    expect(result.uniqueCount).toBe(1);
    expect(result.exactMatches).toBe(1);
  });

  it("should fuzzy match near-typos for long-enough names", () => {
    const result = resolveArtists(["Fleet Foxes", "Fleet Foxs"]);

    expect(result.uniqueCount).toBe(1);
    expect(result.fuzzyMatches).toBe(1);

    const fuzzyRes = result.resolutions.find((r) => r.matchMethod === "fuzzy");
    expect(fuzzyRes).toBeDefined();
    expect(fuzzyRes!.matchedTo).toBe("Fleet Foxes");
    expect(fuzzyRes!.similarity).toBeGreaterThan(0.85);
  });

  it("should NOT fuzzy match short names to avoid false positives", () => {
    // "ESP" and "EPS" are only 3 chars — too short for fuzzy matching
    const result = resolveArtists(["ESP", "EPS"]);

    expect(result.uniqueCount).toBe(2);
    expect(result.fuzzyMatches).toBe(0);
  });

  it("should NOT fuzzy match legitimately different artists", () => {
    const result = resolveArtists(["Beach House", "Beach Bunny"]);

    expect(result.uniqueCount).toBe(2);
    expect(result.fuzzyMatches).toBe(0);
  });

  it("should preserve first-seen raw name as canonical display", () => {
    const result = resolveArtists(["the barr brothers", "The Barr Brothers"]);

    expect(result.uniqueCount).toBe(1);
    // First-seen raw name preserved
    expect(result.canonicalArtists).toEqual(["the barr brothers"]);
  });

  it("should skip artist names that canonicalize to empty", () => {
    const result = resolveArtists(["Fleet Foxes", "---", "Beach House"]);

    expect(result.uniqueCount).toBe(2);
    expect(result.resolutions).toHaveLength(2); // garbage skipped entirely
  });

  it("should handle empty input", () => {
    const result = resolveArtists([]);

    expect(result.uniqueCount).toBe(0);
    expect(result.totalRaw).toBe(0);
    expect(result.canonicalArtists).toEqual([]);
  });

  it("should handle a realistic multi-source scenario", () => {
    const result = resolveArtists([
      // Source 1 (Songkick)
      "Fleet Foxes",
      "The Barr Brothers",
      "Car Seat Headrest",
      "Angel Du$t (US)",
      // Source 2 (Bandsintown) — same artists, different formatting
      "fleet foxes",
      "Barr Brothers",
      "Car Seat Headrest",
      "Angel Du$t",
    ]);

    expect(result.uniqueCount).toBe(4);
    expect(result.exactMatches).toBe(4);
    expect(result.canonicalArtists).toEqual([
      "Fleet Foxes",
      "The Barr Brothers",
      "Car Seat Headrest",
      "Angel Du$t (US)",
    ]);
  });

  it("should allow custom fuzzy threshold", () => {
    // With a very high threshold, "Fleet Foxs" should NOT match "Fleet Foxes"
    const strict = resolveArtists(["Fleet Foxes", "Fleet Foxs"], {
      fuzzyThreshold: 0.99,
    });
    expect(strict.uniqueCount).toBe(2);
    expect(strict.fuzzyMatches).toBe(0);

    // With a lower threshold, it should match
    const loose = resolveArtists(["Fleet Foxes", "Fleet Foxs"], {
      fuzzyThreshold: 0.8,
    });
    expect(loose.uniqueCount).toBe(1);
    expect(loose.fuzzyMatches).toBe(1);
  });
});
