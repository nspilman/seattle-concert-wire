import { createLogger } from "../utils/logger";

const logger = createLogger("venue-matcher");

/**
 * Result of resolving one raw venue entry.
 */
export interface VenueResolution {
  /** The raw venue name as scraped */
  raw: string;
  /** The city associated with the venue */
  city: string;
  /** The canonical (normalized) form used for matching */
  canonical: string;
  /** Whether this was matched to an existing canonical name */
  matched: boolean;
  /** If matched, what it matched against (raw name) */
  matchedTo?: string;
  /** Match method: "exact" (canonical strings equal), "fuzzy" (similarity threshold) */
  matchMethod?: "exact" | "fuzzy";
  /** Similarity score for fuzzy matches (0-1) */
  similarity?: number;
}

/**
 * Summary of all venue matching for a pipeline run.
 */
export interface VenueMatchResult {
  /** Total raw venue entries processed */
  totalRaw: number;
  /** Unique canonical venues after dedup */
  uniqueCount: number;
  /** How many were merged via exact canonical match */
  exactMatches: number;
  /** How many were merged via fuzzy match */
  fuzzyMatches: number;
  /** Individual resolutions */
  resolutions: VenueResolution[];
  /** The final canonical venue list (name + city pairs) */
  canonicalVenues: Array<{ name: string; city: string }>;
}

/**
 * Normalize a venue name to a canonical form for matching.
 *
 * Transformations:
 *  1. Trim whitespace
 *  2. Lowercase
 *  3. Strip leading "the "
 *  4. Strip trailing location qualifiers like "- Old Location", "- Seattle"
 *  5. Normalize unicode/accents to ASCII
 *  6. Remove special characters (except hyphens and spaces)
 *  7. Collapse multiple spaces/hyphens
 *  8. Trim again
 */
/**
 * Known venue aliases — maps variant names to their canonical form.
 * Applied BEFORE canonicalization to merge known duplicates.
 * Keys must be lowercase and trimmed.
 */
const VENUE_ALIASES: Record<string, string> = {
  "the rabbit box": "The Rabbit Box Theatre",
  "rabbit box": "The Rabbit Box Theatre",
  "showbox at the market": "The Showbox",
  "the showbox market": "The Showbox",
  "mammoth nw presents - el corazón": "El Corazon",
  "mammoth nw presents - el corazon": "El Corazon",
  "the crocodile - old location": "The Crocodile",
  "crocodile - old location": "The Crocodile",
};

export function canonicalizeVenueName(name: string): string {
  let s = name.trim().toLowerCase();

  // Check aliases before canonicalization
  const aliasMatch = VENUE_ALIASES[s];
  if (aliasMatch) {
    s = aliasMatch.toLowerCase();
  }

  // Strip trailing dash-separated location qualifiers: "- Old Location", "- Seattle", etc.
  s = s.replace(/\s*-\s+[^-]+$/, "");

  // Strip leading "the "
  s = s.replace(/^the\s+/, "");

  // Normalize unicode to ASCII (e.g., é → e)
  s = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  // Replace special chars (except hyphens and spaces) with nothing
  s = s.replace(/[^\w\s-]/g, "");

  // Collapse whitespace and hyphens
  s = s.replace(/[\s-]+/g, " ").trim();

  return s;
}

/**
 * Compute Levenshtein distance between two strings.
 */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;

  if (a === b) return 0;
  if (m === 0) return n;
  if (n === 0) return m;

  const row = Array.from({ length: n + 1 }, (_, i) => i);

  for (let i = 1; i <= m; i++) {
    let prev = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(
        row[j] + 1,
        prev + 1,
        row[j - 1] + cost
      );
      row[j - 1] = prev;
      prev = val;
    }
    row[n] = prev;
  }

  return row[n];
}

/**
 * Compute similarity between two strings as a ratio (0-1).
 * 1.0 = identical, 0.0 = completely different.
 */
function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - levenshtein(a, b) / maxLen;
}

/** Default similarity threshold for fuzzy matching */
const DEFAULT_FUZZY_THRESHOLD = 0.85;

/**
 * Minimum string length to attempt fuzzy matching.
 * Short venue names produce too many false positives.
 */
const MIN_FUZZY_LENGTH = 5;

/**
 * Composite key for venue dedup: canonical name + lowercase city.
 * Venues in different cities are always distinct.
 */
function venueKey(canonical: string, city: string): string {
  return `${canonical}|||${city.trim().toLowerCase()}`;
}

/**
 * Resolve a list of raw venue entries into deduplicated canonical venues.
 *
 * Matching is scoped WITHIN the same city — venues in different cities
 * are always treated as distinct, even if they share a name.
 *
 * Two-pass approach:
 *  1. Exact match on canonical form within same city
 *  2. Fuzzy match on canonical form for remaining, within same city
 */
export function resolveVenues(
  rawVenues: Array<{ name: string; city: string }>,
  options: { fuzzyThreshold?: number } = {}
): VenueMatchResult {
  const threshold = options.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD;

  // Map from venueKey → { canonical, city, rawName (first seen) }
  const canonicalMap = new Map<string, { canonical: string; city: string; rawName: string }>();
  const resolutions: VenueResolution[] = [];
  let exactMatches = 0;
  let fuzzyMatches = 0;

  for (const { name, city } of rawVenues) {
    const canonical = canonicalizeVenueName(name);
    const cityLower = city.trim().toLowerCase();

    if (!canonical) {
      logger.warn({ raw: name }, "Venue name canonicalized to empty string, skipping");
      continue;
    }

    const key = venueKey(canonical, city);

    // Pass 1: Exact canonical match within same city
    if (canonicalMap.has(key)) {
      exactMatches++;
      resolutions.push({
        raw: name,
        city,
        canonical,
        matched: true,
        matchedTo: canonicalMap.get(key)!.rawName,
        matchMethod: "exact",
        similarity: 1.0,
      });
      continue;
    }

    // Pass 2: Fuzzy match against existing canonical names in the same city
    if (canonical.length >= MIN_FUZZY_LENGTH) {
      let bestMatch: string | undefined;
      let bestScore = 0;
      let bestKey: string | undefined;

      for (const [existingKey, existing] of canonicalMap) {
        // Only fuzzy match within the same city
        if (existing.city.trim().toLowerCase() !== cityLower) continue;
        if (existing.canonical.length < MIN_FUZZY_LENGTH) continue;

        const score = similarity(canonical, existing.canonical);
        if (score >= threshold && score > bestScore) {
          bestScore = score;
          bestMatch = existing.rawName;
          bestKey = existingKey;
        }
      }

      if (bestMatch && bestKey) {
        fuzzyMatches++;
        logger.info(
          { raw: name, matchedTo: bestMatch, similarity: bestScore.toFixed(3) },
          "Fuzzy venue match"
        );
        resolutions.push({
          raw: name,
          city,
          canonical,
          matched: true,
          matchedTo: bestMatch,
          matchMethod: "fuzzy",
          similarity: bestScore,
        });
        continue;
      }
    }

    // No match — register as new canonical entry
    canonicalMap.set(key, { canonical, city, rawName: name });
    resolutions.push({
      raw: name,
      city,
      canonical,
      matched: false,
    });
  }

  const canonicalVenues = [...canonicalMap.values()].map((v) => ({
    name: v.rawName,
    city: v.city,
  }));

  logger.info(
    {
      totalRaw: rawVenues.length,
      uniqueCount: canonicalVenues.length,
      exactMatches,
      fuzzyMatches,
    },
    "Venue resolution complete"
  );

  return {
    totalRaw: rawVenues.length,
    uniqueCount: canonicalVenues.length,
    exactMatches,
    fuzzyMatches,
    resolutions,
    canonicalVenues,
  };
}
