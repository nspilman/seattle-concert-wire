/**
 * Ticketmaster Discovery API adapter.
 *
 * Covers venues that use TicketWeb or Ticketmaster for ticketing:
 *   - The Crocodile (TicketWeb)
 *   - Tractor Tavern (TicketWeb)
 *   - Any other Ticketmaster-family venue
 *
 * Uses the free Discovery API v2:
 *   https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
 *
 * Requires an API key from developer.ticketmaster.com (free tier: 5000 req/day).
 */
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { TicketmasterRawEvent, TicketmasterApiResponse } from "./types";
import { fetchJson } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("ticketmaster");

const TM_BASE_URL = "https://app.ticketmaster.com/discovery/v2";

export interface TicketmasterAdapterConfig {
  apiKey: string;
  /**
   * Venue IDs to fetch events for.
   * Find IDs at: https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/#search-venues-v2
   *
   * Known Seattle venue IDs:
   *   - The Crocodile: KovZpZAJledA
   *   - Tractor Tavern: KovZpZAE6e6A
   */
  venueIds: string[];
  /** Default city for fallback */
  city?: string;
}

/** Pre-configured Seattle TicketWeb venue IDs */
export const SEATTLE_TM_VENUES: Record<string, string> = {
  "The Crocodile": "KovZpZAJledA",
  "Tractor Tavern": "KovZpZAE6e6A",
};

export function createTicketmasterAdapter(
  config: TicketmasterAdapterConfig
): SourceAdapter<TicketmasterRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: TM_BASE_URL,
    auth: {
      kind: "apiKey",
      key: config.apiKey,
      paramName: "apikey",
      in: "query",
    },
    rateLimit: { maxPerMinute: 80 }, // Free tier: ~5 req/sec
  };

  return {
    name: "ticketmaster",
    priority: 6,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { venueCount: config.venueIds.length },
        "Fetching Ticketmaster events"
      );

      const allEvents: TicketmasterRawEvent[] = [];

      for (const venueId of config.venueIds) {
        try {
          const result = await fetchJson({
            url: `${TM_BASE_URL}/events.json`,
            params: {
              apikey: config.apiKey,
              venueId,
              classificationName: "music",
              size: "50",
              sort: "date,asc",
            },
          });

          if (result.kind === "json") {
            const data = result.data as TicketmasterApiResponse;
            const events = data._embedded?.events ?? [];
            allEvents.push(...events);
            logger.debug(
              { venueId, count: events.length },
              "Fetched venue events"
            );
          }
        } catch (err) {
          logger.warn(
            { venueId, error: err },
            "Failed to fetch Ticketmaster venue events"
          );
        }
      }

      return {
        kind: "json",
        data: allEvents,
        url: `${TM_BASE_URL}/events.json`,
        fetchedAt: new Date(),
      };
    },

    parse(raw: FetchResult): TicketmasterRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Ticketmaster adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const data = raw.data;
      if (!Array.isArray(data)) {
        logger.warn("Unexpected Ticketmaster response format");
        return [];
      }

      // Filter to valid events with dates and skip cancelled
      const valid = (data as TicketmasterRawEvent[]).filter((e) => {
        if (!e.id || !e.name || !e.dates?.start?.localDate) return false;
        if (e.dates.status?.code === "cancelled") return false;
        return true;
      });

      logger.info({ count: valid.length }, "Parsed Ticketmaster events");
      return valid;
    },

    normalize(events: TicketmasterRawEvent[]): NormalizedEvent[] {
      return events.map((e) => {
        const venue = e._embedded?.venues?.[0];
        const attractions = e._embedded?.attractions ?? [];
        const lat = venue?.location?.latitude
          ? parseFloat(venue.location.latitude)
          : undefined;
        const lng = venue?.location?.longitude
          ? parseFloat(venue.location.longitude)
          : undefined;

        // Pick the best image (prefer 16:9 ratio, largest)
        const bestImage = e.images
          ?.filter((img) => !img.fallback)
          .sort((a, b) => b.width - a.width)[0];

        // Artists from attractions, fallback to event name
        const artists =
          attractions.length > 0
            ? attractions.map((a) => a.name)
            : [e.name];

        return {
          sourceId: `ticketmaster:${e.id}`,
          sourceName: "ticketmaster",
          title: e.name,
          artists,
          venue: {
            name: venue?.name ?? "Unknown Venue",
            city: venue?.city?.name ?? config.city ?? "Seattle",
            address: venue?.address?.line1,
            latitude: lat && !isNaN(lat) ? lat : undefined,
            longitude: lng && !isNaN(lng) ? lng : undefined,
          },
          eventDate: e.dates.start.localDate!,
          startTime: e.dates.start.dateTime ?? e.dates.start.localTime
            ? `${e.dates.start.localDate}T${e.dates.start.localTime}`
            : undefined,
          eventUrl: e.url,
          description: e.info ?? e.pleaseNote,
          imageUrl: bestImage?.url,
        };
      });
    },
  };
}
