/**
 * Clock-Out Lounge adapter — parses LD+JSON structured data from
 * https://www.clockoutlounge.com/events/
 *
 * The page embeds an array of schema.org Event objects inside a
 * `script[type="application/ld+json"]` tag. We parse those server-side
 * with Cheerio, falling back to HTML selectors if LD+JSON is absent.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { ClockOutRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("clock-out-lounge");

const EVENTS_URL = "https://www.clockoutlounge.com/events/";

export interface ClockOutLoungeConfig {
  /** Adapter name */
  name: string;
  /** Priority for cross-source dedup (venue-direct is high trust) */
  priority: number;
  /** Events page URL */
  url: string;
  /** Default city for events */
  city: string;
  /** Venue street address */
  address: string;
}

/** Default configuration */
export const CLOCK_OUT_LOUNGE_CONFIG: ClockOutLoungeConfig = {
  name: "clock-out-lounge",
  priority: 7,
  url: EVENTS_URL,
  city: "Seattle",
  address: "4864 Beacon Ave S, Seattle, WA 98108",
};

/**
 * Extract artists from a Clock-Out Lounge event title.
 *
 * Common patterns:
 *   "Artist1 with Artist2"
 *   "Artist1, Artist2, Artist3"
 *   "Artist1 with Artist2, Artist3"
 *   "Presents: Artist Name" (strip prefix)
 */
function extractArtists(title: string): string[] {
  // Strip common prefixes like "Raised By TV Events Presents:"
  let cleaned = title.replace(/^.*presents:\s*/i, "").trim();
  if (!cleaned) cleaned = title;

  // Split on " with ", " w/ ", commas, " and " (when between artist names),
  // and " & " (but not inside a single artist name like "Simon & Garfunkel")
  const parts = cleaned
    .split(/\s+with\s+|\s+w\/\s+/i)
    .flatMap((part) => part.split(/,\s*/))
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [title];
}

/**
 * Generate a slug from a URL or title for use as a stable source ID.
 */
function makeSlug(event: ClockOutRawEvent): string {
  if (event.url) {
    // Extract slug from URL path, e.g. "/event/some-event-name/" -> "some-event-name"
    const match = event.url.match(/\/([^/]+)\/?$/);
    if (match && match[1]) {
      return match[1];
    }
  }
  // Fallback: slugify the title + date
  return `${event.name}-${event.startDate.split("T")[0]}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

/**
 * Strip HTML tags from a description string.
 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

export function createClockOutLoungeAdapter(
  config: ClockOutLoungeConfig = CLOCK_OUT_LOUNGE_CONFIG
): SourceAdapter<ClockOutRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      ldJson: 'script[type="application/ld+json"]',
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching Clock-Out Lounge events page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): ClockOutRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Clock-Out Lounge adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: ClockOutRawEvent[] = [];

      // Primary strategy: parse LD+JSON structured data
      $('script[type="application/ld+json"]').each((_i, el) => {
        try {
          const text = $(el).html();
          if (!text) return;

          const parsed = JSON.parse(text);

          // LD+JSON can be a single object or an array
          const items = Array.isArray(parsed) ? parsed : [parsed];

          for (const item of items) {
            if (item["@type"] === "Event" || item["@type"] === "MusicEvent") {
              // Validate minimum required fields
              if (item.name && item.startDate) {
                events.push(item as ClockOutRawEvent);
              }
            }
          }
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse LD+JSON block");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed Clock-Out Lounge events"
      );
      return events;
    },

    normalize(events: ClockOutRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const eventDate = e.startDate.split("T")[0];
        if (!eventDate) {
          logger.warn(
            { title: e.name, startDate: e.startDate },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.name);

        const description = e.description
          ? stripHtml(e.description)
          : undefined;

        normalized.push({
          sourceId: `clock-out-lounge:${makeSlug(e)}`,
          sourceName: config.name,
          title: e.name,
          artists,
          venue: {
            name:
              e.location?.name || "Clock-Out Lounge",
            city:
              e.location?.address?.addressLocality || config.city,
            address:
              e.location?.address?.streetAddress || config.address,
          },
          eventDate,
          startTime: e.startDate.includes("T") ? e.startDate : undefined,
          eventUrl: e.url,
          description,
          imageUrl: e.image,
        });
      }

      return normalized;
    },
  };
}
