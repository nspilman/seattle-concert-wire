// ──── Fetch Strategy Types ────

export interface ApiFetchConfig {
  kind: "api";
  baseUrl: string;
  auth: ApiAuth;
  headers?: Record<string, string>;
  rateLimit?: { maxPerMinute: number };
}

export interface ScrapeFetchConfig {
  kind: "scrape";
  url: string;
  selectors: Record<string, string>;
  pagination?: PaginationConfig;
}

export type FetchConfig = ApiFetchConfig | ScrapeFetchConfig;

// ──── Auth Types ────

export type ApiAuth =
  | { kind: "apiKey"; key: string; paramName: string; in: "query" | "header" }
  | { kind: "bearer"; token: string }
  | { kind: "none" };

// ──── Pagination ────

export interface PaginationConfig {
  type: "page" | "offset" | "cursor";
  pageSize: number;
}

// ──── Fetch Result (discriminated by response type) ────

export type FetchResult =
  | { kind: "html"; body: string; url: string; fetchedAt: Date }
  | { kind: "json"; data: unknown; url: string; fetchedAt: Date };

// ──── Normalized Event (universal output schema) ────

export interface NormalizedEvent {
  /** Unique ID within the source, e.g. "songkick:12345" */
  sourceId: string;
  /** Source adapter name, e.g. "songkick" | "bandsintown" */
  sourceName: string;
  title: string;
  artists: string[];
  venue: {
    name: string;
    city: string;
    address?: string;
    latitude?: number;
    longitude?: number;
  };
  /** ISO date string (YYYY-MM-DD) */
  eventDate: string;
  /** ISO datetime string */
  startTime?: string;
  eventUrl?: string;
  description?: string;
  imageUrl?: string;
}

// ──── Source Adapter Interface ────

/**
 * A source adapter that knows how to fetch, parse, and normalize
 * events from a specific data source.
 *
 * Generic over TRaw — the source-specific raw event shape.
 * This type is erased at the normalize() boundary, producing
 * the universal NormalizedEvent.
 */
export interface SourceAdapter<TRaw> {
  readonly name: string;
  readonly priority: number;
  readonly fetchConfig: FetchConfig;

  /**
   * Fetch raw data from the source.
   * Returns the raw HTTP response body — HTML string or parsed JSON.
   */
  fetch(): Promise<FetchResult>;

  /**
   * Parse the raw response into source-specific event objects.
   * TRaw is fully typed per-source (e.g., SongkickRawEvent, BandsintownRawEvent).
   */
  parse(raw: FetchResult): TRaw[];

  /**
   * Normalize source-specific events into the universal schema.
   * This is the type-erasure boundary.
   */
  normalize(events: TRaw[]): NormalizedEvent[];
}

// ──── Source Registry ────

/** Existentially-typed adapter — hides TRaw for the registry */
export type AnySourceAdapter = SourceAdapter<any>;

export class SourceRegistry {
  private adapters = new Map<string, AnySourceAdapter>();

  register(adapter: AnySourceAdapter): void {
    this.adapters.set(adapter.name, adapter);
  }

  get(name: string): AnySourceAdapter | undefined {
    return this.adapters.get(name);
  }

  getAll(): AnySourceAdapter[] {
    return [...this.adapters.values()];
  }

  getNames(): string[] {
    return [...this.adapters.keys()];
  }

  /**
   * Run the full adapter pipeline for one source.
   * Type safety is maintained within the adapter — the registry
   * just orchestrates the calls.
   */
  async processSource(
    adapter: AnySourceAdapter
  ): Promise<NormalizedEvent[]> {
    const raw = await adapter.fetch();
    const parsed = adapter.parse(raw);
    const normalized = adapter.normalize(parsed);
    // Clean artist names across all adapters
    for (const event of normalized) {
      event.artists = event.artists
        .map(cleanArtistName)
        .filter((a) => a.length > 0);
    }
    return normalized;
  }
}

/**
 * Event title prefixes that should be stripped from artist names.
 * These appear when sources use the full event title as a performer name
 * (e.g., Songkick LD+JSON listing "An Evening With Band of Horses" as a performer).
 */
const EVENT_PREFIXES =
  /^(an\s+(intimate\s+)?evening\s+(with|w\/)\s+|a\s+night\s+(with|w\/)\s+|live:\s*)/i;

/**
 * Clean an artist name by stripping event-title prefixes.
 * Returns empty string if the entire name is just a prefix (e.g., "An Evening").
 */
export function cleanArtistName(name: string): string {
  const cleaned = name.replace(EVENT_PREFIXES, "").trim();
  // If the cleaned name is empty or is just "with"/"w/", the original was junk
  if (!cleaned || /^(with|w\/)$/i.test(cleaned)) return "";
  // Reject names that are clearly event-title fragments, not artist names
  if (/^an\s+(intimate\s+)?evening$/i.test(name.trim())) return "";
  if (/^a\s+night$/i.test(name.trim())) return "";
  return cleaned;
}
