/**
 * Dice.fm adapter — fetches events from the Dice Partners API (v2).
 *
 * Configurable for multiple venues. Each venue has its own API key and
 * filter parameters. The adapter handles pagination via `links.next`.
 */
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { DiceRawEvent, DiceApiResponse } from "./types";
import { fetchJson } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("dice");

const DICE_BASE_URL = "https://partners-endpoint.dice.fm/api/v2/events";
const PAGE_SIZE = 50;

/** Configuration for a single Dice venue */
export interface DiceVenueConfig {
  /** Adapter name, e.g. "dice-sunset-tavern" */
  name: string;
  /** API key for the x-api-key header */
  apiKey: string;
  /** Query params for filtering (e.g. filter[promoters][], filter[venues][]) */
  filters: Record<string, string | string[]>;
  /** Fallback venue name when event has none */
  defaultVenue: string;
  /** Default city */
  city: string;
  /** Priority for cross-source dedup */
  priority: number;
}

/** Pre-configured Seattle Dice venues */
export const SEATTLE_DICE_VENUES: DiceVenueConfig[] = [
  {
    name: "dice-sunset-tavern",
    apiKey: "uZgJttkg0G75xfWU7xCDI7nOQO9xhwAH4mC9xjr3",
    filters: { "filter[promoters][]": "Bars We Like, Inc dba Sunset Tavern" },
    defaultVenue: "The Sunset Tavern",
    city: "Seattle",
    priority: 7,
  },
  {
    name: "dice-vera-project",
    apiKey: "zVXg21HmAF43lbgnB79QM5CUzcHYG0Gx5M6DjHdD",
    filters: { "filter[venues][]": ["The Vera Project", "The Black Lodge"] },
    defaultVenue: "The Vera Project",
    city: "Seattle",
    priority: 7,
  },
];

/**
 * Build the query string for a Dice API request.
 * Handles array-valued filter params by repeating the key.
 */
function buildQueryString(
  filters: Record<string, string | string[]>,
  page: number
): string {
  const params = new URLSearchParams();
  params.set("page[size]", String(PAGE_SIZE));
  params.set("page[number]", String(page));
  params.set("types", "linkout,event");

  for (const [key, value] of Object.entries(filters)) {
    if (Array.isArray(value)) {
      for (const v of value) {
        params.append(key, v);
      }
    } else {
      params.append(key, value);
    }
  }

  return params.toString();
}

/**
 * Format a price in cents to a display string (e.g. 3657 -> "$36.57").
 * Returns undefined if the price is zero or missing.
 */
function formatPrice(cents: number | undefined): string | undefined {
  if (!cents || cents <= 0) return undefined;
  return `$${(cents / 100).toFixed(2)}`;
}

/**
 * Extract a price range string from ticket types.
 * Returns e.g. "$15.00" or "$15.00 - $25.00".
 */
function extractPriceRange(
  ticketTypes: DiceRawEvent["ticket_types"]
): string | undefined {
  if (!ticketTypes || ticketTypes.length === 0) return undefined;

  const prices = ticketTypes
    .map((t) => t.price?.face_value)
    .filter((p): p is number => typeof p === "number" && p > 0)
    .sort((a, b) => a - b);

  if (prices.length === 0) return undefined;

  const low = formatPrice(prices[0]);
  const high = formatPrice(prices[prices.length - 1]);

  if (!low) return undefined;
  if (prices.length === 1 || low === high) return low;
  return `${low} - ${high}`;
}

/**
 * Extract artist names from the event, preferring detailed_artists
 * over the plain artists array.
 */
function extractArtists(event: DiceRawEvent): string[] {
  if (event.detailed_artists && event.detailed_artists.length > 0) {
    return event.detailed_artists.map((a) => a.name).filter(Boolean);
  }
  if (event.artists && event.artists.length > 0) {
    return event.artists.filter(Boolean);
  }
  // Fall back to the event name as the sole artist
  return [event.name];
}

/**
 * Convert a UTC ISO datetime to a local date string (YYYY-MM-DD)
 * using the event's timezone.
 */
function utcToLocalDate(utcDatetime: string, timezone: string): string {
  try {
    const date = new Date(utcDatetime);
    // Use Intl to format in the event's timezone
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(date);
    return parts; // en-CA format is YYYY-MM-DD
  } catch {
    // Fallback: just split the UTC string
    return utcDatetime.split("T")[0];
  }
}

/**
 * Convert a UTC ISO datetime to a local ISO datetime string
 * using the event's timezone.
 */
function utcToLocalDatetime(utcDatetime: string, timezone: string): string {
  try {
    const date = new Date(utcDatetime);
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
    return utcDatetime;
  }
}

/**
 * Get the best image URL from a Dice event.
 */
function extractImageUrl(event: DiceRawEvent): string | undefined {
  if (event.images && event.images.length > 0) {
    return event.images[0].url;
  }
  if (event.event_images) {
    const first = Object.values(event.event_images)[0];
    if (first) return first.url;
  }
  return undefined;
}

export function createDiceAdapter(
  config: DiceVenueConfig
): SourceAdapter<DiceRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: DICE_BASE_URL,
    auth: {
      kind: "apiKey",
      key: config.apiKey,
      paramName: "x-api-key",
      in: "header",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { venue: config.name, filters: config.filters },
        "Fetching Dice events"
      );

      const allEvents: DiceRawEvent[] = [];
      let page = 1;
      let hasMore = true;

      while (hasMore) {
        const qs = buildQueryString(config.filters, page);
        const url = `${DICE_BASE_URL}?${qs}`;

        const result = await fetchJson({
          url,
          headers: { "x-api-key": config.apiKey },
        });

        if (result.kind !== "json") {
          logger.warn("Unexpected non-JSON response from Dice API");
          break;
        }

        const response = result.data as DiceApiResponse;
        if (response.data && Array.isArray(response.data)) {
          allEvents.push(...response.data);
        }

        // Check for next page
        hasMore = !!response.links?.next;
        page++;

        logger.debug(
          {
            page: page - 1,
            eventsOnPage: response.data?.length ?? 0,
            totalSoFar: allEvents.length,
            hasMore,
          },
          "Dice pagination progress"
        );
      }

      logger.info(
        { venue: config.name, totalEvents: allEvents.length },
        "Finished fetching Dice events"
      );

      return {
        kind: "json",
        data: { data: allEvents, links: { self: DICE_BASE_URL, next: null } },
        url: DICE_BASE_URL,
        fetchedAt: new Date(),
      };
    },

    parse(raw: FetchResult): DiceRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Dice adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const response = raw.data as DiceApiResponse;
      if (!response?.data || !Array.isArray(response.data)) {
        logger.warn("Unexpected Dice response format (missing data array)");
        return [];
      }

      // Filter to events with minimum required fields
      const valid = response.data.filter(
        (e) => e.id && e.name && e.date && e.url
      );

      logger.info(
        { total: response.data.length, valid: valid.length },
        "Parsed Dice events"
      );
      return valid;
    },

    normalize(events: DiceRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const tz = e.timezone || "America/Los_Angeles";
        const eventDate = utcToLocalDate(e.date, tz);

        if (!eventDate) {
          logger.warn(
            { title: e.name, date: e.date },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = extractArtists(e);
        const venueName =
          e.venue ||
          e.venues?.[0]?.name ||
          config.defaultVenue;

        const priceRange = extractPriceRange(e.ticket_types);
        const description = [
          e.raw_description || e.description,
          priceRange ? `Price: ${priceRange}` : undefined,
          e.age_limit ? `Ages: ${e.age_limit}` : undefined,
        ]
          .filter(Boolean)
          .join(" | ");

        normalized.push({
          sourceId: `dice:${e.id}`,
          sourceName: config.name,
          title: e.name,
          artists,
          venue: {
            name: venueName,
            city: config.city,
          },
          eventDate,
          startTime: utcToLocalDatetime(e.date, tz),
          eventUrl: e.url,
          description: description || undefined,
          imageUrl: extractImageUrl(e),
        });
      }

      return normalized;
    },
  };
}
