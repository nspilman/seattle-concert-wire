/**
 * The Rabbit Box adapter — fetches events from Squarespace JSON API.
 *
 * The venue website at therabbitboxseattle.com uses Squarespace, which
 * exposes a JSON API at /events?format=json. The response contains an
 * `items` array with calendar event objects.
 */
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { RabbitBoxRawEvent } from "./types";
import { fetchJson } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("rabbit-box");

const EVENTS_URL = "https://www.therabbitboxseattle.com/events?format=json";
const VENUE_NAME = "The Rabbit Box";
const CITY = "Seattle";
const ADDRESS = "1425 10th Ave, Seattle, WA 98122";
const PRIORITY = 7; // venue-direct
const BASE_URL = "https://www.therabbitboxseattle.com";

/**
 * Extract artists from a Rabbit Box event title.
 *
 * Common patterns:
 *   "Artist1 + Artist2"
 *   "Artist1 w/ Artist2"
 *   "Artist1 with Artist2"
 *   "Artist1, Artist2, Artist3"
 *   "Artist1 + Artist2 w/ Artist3"
 */
export function extractArtists(title: string): string[] {
  // Strip common prefixes
  let cleaned = title.replace(/^.*presents:\s*/i, "").trim();
  if (!cleaned) cleaned = title;

  // Split on +, " with ", " w/ "
  const parts = cleaned
    .split(/\s*\+\s*|\s+with\s+|\s+w\/\s+/i)
    .flatMap((part) => part.split(/,\s*/))
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [title];
}

/**
 * Strip HTML tags from a string.
 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

/**
 * Extract a slug from a Squarespace fullUrl path.
 * e.g. "/events/some-event-name" -> "some-event-name"
 */
function extractSlug(fullUrl: string): string {
  const match = fullUrl.match(/\/([^/]+)\/?$/);
  return match?.[1] ?? fullUrl.replace(/^\/+/, "").replace(/\/+/g, "-");
}

/**
 * Convert epoch milliseconds to an ISO datetime string.
 */
function epochMsToIso(epochMs: number): string {
  return new Date(epochMs).toISOString();
}

/**
 * Convert epoch milliseconds to a date string (YYYY-MM-DD).
 */
function epochMsToDate(epochMs: number): string {
  return new Date(epochMs).toISOString().split("T")[0];
}

export function createRabbitBoxAdapter(): SourceAdapter<RabbitBoxRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: EVENTS_URL,
    auth: { kind: "none" },
  };

  return {
    name: "rabbit-box",
    priority: PRIORITY,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: EVENTS_URL }, "Fetching Rabbit Box events");
      return fetchJson({ url: EVENTS_URL });
    },

    parse(raw: FetchResult): RabbitBoxRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Rabbit Box adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const data = raw.data as { items?: RabbitBoxRawEvent[]; upcoming?: RabbitBoxRawEvent[] };
      const events = data.upcoming ?? data.items ?? [];

      logger.info({ count: events.length }, "Parsed Rabbit Box events");
      return events;
    },

    normalize(events: RabbitBoxRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        if (!e.startDate) {
          logger.warn(
            { id: e.id, title: e.title },
            "Event missing startDate, skipping"
          );
          continue;
        }

        const eventDate = epochMsToDate(e.startDate);
        if (!eventDate) {
          logger.warn(
            { id: e.id, title: e.title },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.title);
        const slug = extractSlug(e.fullUrl);

        const description = e.body ? stripHtml(e.body) : undefined;
        // Only include non-empty descriptions
        const finalDescription =
          description && description.length > 0 ? description : undefined;

        const eventUrl = e.fullUrl
          ? `${BASE_URL}${e.fullUrl}`
          : undefined;

        normalized.push({
          sourceId: `rabbit-box:${slug}`,
          sourceName: "rabbit-box",
          title: e.title,
          artists,
          venue: {
            name: e.location?.addressTitle || VENUE_NAME,
            city: CITY,
            address: ADDRESS,
          },
          eventDate,
          startTime: epochMsToIso(e.startDate),
          eventUrl,
          description: finalDescription,
          imageUrl: e.assetUrl ?? undefined,
        });
      }

      return normalized;
    },
  };
}
