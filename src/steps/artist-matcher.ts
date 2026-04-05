import { createLogger } from "../utils/logger";

const logger = createLogger("artist-matcher");

/**
 * Result of resolving one raw artist name.
 */
export interface ArtistResolution {
  /** The raw name as scraped */
  raw: string;
  /** The canonical (normalized) form used for matching */
  canonical: string;
  /** Whether this was matched to an existing canonical name */
  matched: boolean;
  /** If matched, what it matched against */
  matchedTo?: string;
  /** Match method: "exact" (canonical strings equal), "fuzzy" (similarity threshold) */
  matchMethod?: "exact" | "fuzzy";
  /** Similarity score for fuzzy matches (0-1) */
  similarity?: number;
}

/**
 * Summary of all artist matching for a pipeline run.
 */
export interface ArtistMatchResult {
  /** Total raw artist names processed */
  totalRaw: number;
  /** Unique canonical names after dedup */
  uniqueCount: number;
  /** How many were merged via exact canonical match */
  exactMatches: number;
  /** How many were merged via fuzzy match */
  fuzzyMatches: number;
  /** Individual resolutions */
  resolutions: ArtistResolution[];
  /** The final canonical artist list */
  canonicalArtists: string[];
}

/**
 * Normalize an artist name to a canonical form for matching.
 *
 * Transformations:
 *  1. Trim whitespace
 *  2. Lowercase
 *  3. Strip leading "the " (but preserve in raw name)
 *  4. Strip trailing parenthetical qualifiers like "(US)", "(DJ Set)"
 *  5. Normalize unicode/accents to ASCII
 *  6. Collapse multiple spaces/hyphens
 *  7. Trim again
 */
export function canonicalizeArtistName(name: string): string {
  let s = name.trim().toLowerCase();

  // Strip trailing parenthetical qualifiers: "(US)", "(DJ Set)", "(Live)", etc.
  s = s.replace(/\s*\([^)]*\)\s*$/g, "");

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
 * Used for fuzzy artist name matching.
 */
export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;

  // Optimize for common cases
  if (a === b) return 0;
  if (m === 0) return n;
  if (n === 0) return m;

  // Use single-row DP for space efficiency
  const row = Array.from({ length: n + 1 }, (_, i) => i);

  for (let i = 1; i <= m; i++) {
    let prev = i;
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const val = Math.min(
        row[j] + 1, // deletion
        prev + 1, // insertion
        row[j - 1] + cost // substitution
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
export function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - levenshtein(a, b) / maxLen;
}

/** Default similarity threshold for fuzzy matching */
const DEFAULT_FUZZY_THRESHOLD = 0.85;

/**
 * Minimum string length to attempt fuzzy matching.
 * Short names like "ESP" or "Ber" produce too many false positives.
 */
const MIN_FUZZY_LENGTH = 5;

/**
 * Resolve a list of raw artist names into deduplicated canonical names.
 *
 * Two-pass approach:
 *  1. Exact match on canonical form (covers case, "The", punctuation diffs)
 *  2. Fuzzy match on canonical form for remaining (covers typos, minor variations)
 */
export function resolveArtists(
  rawNames: string[],
  options: { fuzzyThreshold?: number } = {}
): ArtistMatchResult {
  const threshold = options.fuzzyThreshold ?? DEFAULT_FUZZY_THRESHOLD;

  // Map from canonical name → first raw name seen (the "display" name)
  const canonicalMap = new Map<string, string>();
  const resolutions: ArtistResolution[] = [];
  let exactMatches = 0;
  let fuzzyMatches = 0;

  for (const raw of rawNames) {
    const canonical = canonicalizeArtistName(raw);

    if (!canonical) {
      logger.warn({ raw }, "Artist name canonicalized to empty string, skipping");
      continue;
    }

    // Pass 1: Exact canonical match
    if (canonicalMap.has(canonical)) {
      exactMatches++;
      resolutions.push({
        raw,
        canonical,
        matched: true,
        matchedTo: canonicalMap.get(canonical)!,
        matchMethod: "exact",
        similarity: 1.0,
      });
      continue;
    }

    // Pass 2: Fuzzy match against existing canonical names
    // Only attempt if the canonical name is long enough
    if (canonical.length >= MIN_FUZZY_LENGTH) {
      let bestMatch: string | undefined;
      let bestScore = 0;
      let bestRaw: string | undefined;

      for (const [existingCanonical, existingRaw] of canonicalMap) {
        if (existingCanonical.length < MIN_FUZZY_LENGTH) continue;

        const score = similarity(canonical, existingCanonical);
        if (score >= threshold && score > bestScore) {
          bestScore = score;
          bestMatch = existingCanonical;
          bestRaw = existingRaw;
        }
      }

      if (bestMatch && bestRaw) {
        fuzzyMatches++;
        logger.info(
          { raw, matchedTo: bestRaw, similarity: bestScore.toFixed(3) },
          "Fuzzy artist match"
        );
        resolutions.push({
          raw,
          canonical,
          matched: true,
          matchedTo: bestRaw,
          matchMethod: "fuzzy",
          similarity: bestScore,
        });
        continue;
      }
    }

    // No match — register as new canonical entry
    canonicalMap.set(canonical, raw);
    resolutions.push({
      raw,
      canonical,
      matched: false,
    });
  }

  const canonicalArtists = [...canonicalMap.values()];

  logger.info(
    {
      totalRaw: rawNames.length,
      uniqueCount: canonicalArtists.length,
      exactMatches,
      fuzzyMatches,
    },
    "Artist resolution complete"
  );

  return {
    totalRaw: rawNames.length,
    uniqueCount: canonicalArtists.length,
    exactMatches,
    fuzzyMatches,
    resolutions,
    canonicalArtists,
  };
}
