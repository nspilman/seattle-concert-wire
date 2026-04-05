/**
 * Tixr adapter — fetches events from the Tixr API (v1).
 *
 * Configurable for multiple venues. Each venue has its own group ID,
 * partner key, and origin/referer for bypassing DataDome.
 */
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { TixrRawEvent } from "./types";
import { createLogger } from "../../utils/logger";

const logger = createLogger("tixr");

const TIXR_BASE_URL = "https://www.tixr.com/v1/groups";

/** Configuration for a single Tixr venue */
export interface TixrVenueConfig {
  /** Adapter name, e.g. "nectar-lounge" */
  name: string;
  /** Tixr group ID */
  groupId: number;
  /** Partner key (cpk query param) */
  cpk: string;
  /** Origin header (the venue website) */
  origin: string;
  /** Referer header (the venue events page) */
  referer: string;
  /** Fallback venue name */
  venueName: string;
  /** Default venue address */
  venueAddress: string;
  /** Default city */
  city: string;
  /** Priority for cross-source dedup */
  priority?: number;
}

/** Pre-configured Seattle Tixr venues */
export const SEATTLE_TIXR_VENUES: TixrVenueConfig[] = [
  {
    name: "nectar-lounge",
    groupId: 748,
    cpk: "MTU1OQ==",
    origin: "https://nectarlounge.com",
    referer: "https://nectarlounge.com/events/",
    venueName: "Nectar Lounge",
    venueAddress: "412 N 36th St, Seattle, WA 98103",
    city: "Seattle",
  },
  {
    name: "hidden-hall",
    groupId: 2463,
    cpk: "MTU1OQ==",
    origin: "https://nectarlounge.com",
    referer: "https://nectarlounge.com/events/",
    venueName: "Hidden Hall",
    venueAddress: "412 N 36th St, Seattle, WA 98103",
    city: "Seattle",
  },
];

/**
 * Build the required headers for bypassing DataDome on the Tixr API.
 */
function buildHeaders(config: TixrVenueConfig): Record<string, string> {
  return {
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36",
    Accept: "application/json, text/javascript, */*; q=0.01",
    Origin: config.origin,
    Referer: config.referer,
    "sec-ch-ua": '"Chromium";v="143"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"macOS"',
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "cross-site",
    "X-Requested-With": "XMLHttpRequest",
  };
}

/**
 * Build the Tixr API URL for a given venue config.
 */
function buildUrl(config: TixrVenueConfig): string {
  return `${TIXR_BASE_URL}/${config.groupId}/events?cpk=${encodeURIComponent(config.cpk)}`;
}

/**
 * Strip HTML tags from a string, returning plain text.
 */
function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Convert epoch milliseconds to an ISO date string (YYYY-MM-DD)
 * in the event's timezone.
 */
function epochToLocalDate(epochMs: number, timezone: string): string {
  try {
    const date = new Date(epochMs);
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    return parts; // en-CA format is YYYY-MM-DD
  } catch {
    // Fallback: use UTC
    return new Date(epochMs).toISOString().split("T")[0];
  }
}

/**
 * Convert epoch milliseconds to a local ISO datetime string
 * in the event's timezone.
 */
function epochToLocalDatetime(epochMs: number, timezone: string): string {
  try {
    const date = new Date(epochMs);
    const formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value ?? "";
    return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
  } catch {
    return new Date(epochMs).toISOString();
  }
}

/**
 * Extract artist names from a Tixr event headline.
 *
 * Splits on common separators: "with", "w/", "+", commas.
 * Also handles "Headline with Support1, Support2" patterns.
 */
export function extractArtists(headline: string): string[] {
  if (!headline) return [];

  // Split on " with ", " w/ ", " + ", ", " (in that order of precedence)
  // First split on "with" / "w/" to separate headliner from support
  const withParts = headline.split(/\s+(?:with|w\/)\s+/i);

  const artists: string[] = [];

  for (const part of withParts) {
    // Split each part on " + " and ", "
    const subParts = part
      .split(/\s*\+\s*|\s*,\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    artists.push(...subParts);
  }

  return artists;
}

/**
 * Get the lowest ticket price from the sales array.
 * Returns a formatted price string or undefined.
 */
function extractLowestPrice(sales: TixrRawEvent["sales"]): string | undefined {
  if (!sales || sales.length === 0) return undefined;

  const prices = sales
    .map((s) => s.current_price)
    .filter((p): p is number => typeof p === "number" && p > 0)
    .sort((a, b) => a - b);

  if (prices.length === 0) return undefined;

  return `$${prices[0].toFixed(2)}`;
}

export function createTixrAdapter(
  config: TixrVenueConfig
): SourceAdapter<TixrRawEvent> {
  const apiUrl = buildUrl(config);

  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: TIXR_BASE_URL,
    auth: { kind: "none" },
    headers: buildHeaders(config),
  };

  return {
    name: config.name,
    priority: config.priority ?? 5,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { venue: config.name, groupId: config.groupId },
        "Fetching Tixr events"
      );

      const headers = buildHeaders(config);
      const maxRetries = 2;
      let lastErr: unknown;

      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          const response = await fetch(apiUrl, {
            method: "GET",
            headers,
            signal: AbortSignal.timeout(30_000),
          });

          if (!response.ok) {
            const body = await response.text();
            const isRetryable = response.status >= 500 || response.status === 429;

            if (isRetryable && attempt < maxRetries) {
              const delayMs = 1000 * 2 ** attempt;
              logger.warn(
                { venue: config.name, status: response.status, attempt: attempt + 1, delayMs },
                "Tixr fetch failed, retrying"
              );
              await new Promise((r) => setTimeout(r, delayMs));
              continue;
            }

            logger.error(
              { venue: config.name, status: response.status, body: body.slice(0, 500) },
              "Tixr API request failed"
            );
            throw new Error(`Tixr API returned ${response.status}: ${response.statusText}`);
          }

          const data = await response.json();

          logger.info(
            { venue: config.name, totalEvents: Array.isArray(data) ? data.length : 0 },
            "Finished fetching Tixr events"
          );

          return {
            kind: "json",
            data,
            url: apiUrl,
            fetchedAt: new Date(),
          };
        } catch (err) {
          lastErr = err;
          if (attempt < maxRetries && !(err instanceof Error && err.message.includes("Tixr API returned"))) {
            const delayMs = 1000 * 2 ** attempt;
            logger.warn(
              { venue: config.name, attempt: attempt + 1, delayMs, err },
              "Tixr fetch error, retrying"
            );
            await new Promise((r) => setTimeout(r, delayMs));
          } else {
            throw err;
          }
        }
      }

      throw lastErr;
    },

    parse(raw: FetchResult): TixrRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Tixr adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const data = raw.data;
      if (!Array.isArray(data)) {
        logger.warn("Unexpected Tixr response format (expected JSON array)");
        return [];
      }

      // Filter out private events and events without start_date
      const valid = data.filter(
        (e: TixrRawEvent) =>
          e.category !== "PrivateEvent" && e.start_date != null
      );

      logger.info(
        { total: data.length, valid: valid.length },
        "Parsed Tixr events"
      );
      return valid;
    },

    normalize(events: TixrRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        if (e.start_date == null) continue;

        const tz = e.venue?.timezone || "America/Los_Angeles";
        const eventDate = epochToLocalDate(e.start_date, tz);

        if (!eventDate) {
          logger.warn(
            { title: e.headline, start_date: e.start_date },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.headline);
        const venueName = e.venue?.name || config.venueName;

        const price = extractLowestPrice(e.sales);
        const plainDescription = e.description
          ? stripHtml(e.description)
          : undefined;
        const descriptionParts = [
          plainDescription,
          price ? `Price: ${price}` : undefined,
          e.age_restriction ? `Ages: ${e.age_restriction}+` : undefined,
        ].filter(Boolean);

        normalized.push({
          sourceId: `${config.name}:${e.id}`,
          sourceName: config.name,
          title: e.headline || e.name,
          artists,
          venue: {
            name: venueName,
            city: config.city,
            address: config.venueAddress,
          },
          eventDate,
          startTime: epochToLocalDatetime(e.start_date, tz),
          eventUrl: e.url,
          description: descriptionParts.join(" | ") || undefined,
          imageUrl: e.flyer_url || undefined,
        });
      }

      return normalized;
    },
  };
}
