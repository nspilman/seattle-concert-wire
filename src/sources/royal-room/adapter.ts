/**
 * The Royal Room adapter — parses server-rendered HTML from
 * https://theroyalroomseattle.com/events/
 *
 * The site uses the wp-event-manager WordPress plugin. Event data
 * is fully server-rendered in the initial HTML — no LD+JSON or
 * client-side hydration needed. We parse with Cheerio.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { RoyalRoomRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("royal-room");

const EVENTS_URL = "https://theroyalroomseattle.com/events/";

export interface RoyalRoomConfig {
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
export const ROYAL_ROOM_CONFIG: RoyalRoomConfig = {
  name: "royal-room",
  priority: 7,
  url: EVENTS_URL,
  city: "Seattle",
  address: "5000 Rainier Ave S, Seattle, WA 98118",
};

/**
 * Parse a date/time string like "Tuesday, March 24, 2026 @ 06:30 PM"
 * into { eventDate: "2026-03-24", startTime: "2026-03-24T18:30:00" }.
 *
 * Returns null if parsing fails.
 */
export function parseDateTimeText(text: string): {
  eventDate: string;
  startTime: string;
} | null {
  // Expected format: "DayOfWeek, Month DD, YYYY @ HH:MM AM/PM"
  const match = text.match(
    /(\w+),\s+(\w+)\s+(\d{1,2}),\s+(\d{4})\s+@\s+(\d{1,2}):(\d{2})\s+(AM|PM)/i
  );
  if (!match) return null;

  const [, , monthName, dayStr, yearStr, hourStr, minuteStr, ampm] = match;

  const monthMap: Record<string, string> = {
    january: "01",
    february: "02",
    march: "03",
    april: "04",
    may: "05",
    june: "06",
    july: "07",
    august: "08",
    september: "09",
    october: "10",
    november: "11",
    december: "12",
  };

  const monthNum = monthMap[monthName.toLowerCase()];
  if (!monthNum) return null;

  const day = dayStr.padStart(2, "0");
  const year = yearStr;

  // Convert 12-hour to 24-hour
  let hour = parseInt(hourStr, 10);
  if (ampm.toUpperCase() === "PM" && hour !== 12) hour += 12;
  if (ampm.toUpperCase() === "AM" && hour === 12) hour = 0;
  const hour24 = hour.toString().padStart(2, "0");
  const minute = minuteStr.padStart(2, "0");

  const eventDate = `${year}-${monthNum}-${day}`;
  const startTime = `${eventDate}T${hour24}:${minute}:00`;

  return { eventDate, startTime };
}

/**
 * Extract artists from a Royal Room event title.
 *
 * Common patterns:
 *   "Artist1 with Artist2"
 *   "Artist1, Artist2, Artist3"
 *   "Artist1 with Artist2, Artist3"
 *   "Presents: Artist Name" (strip prefix)
 */
function extractArtists(title: string): string[] {
  // Strip common prefixes like "Something Presents:"
  let cleaned = title.replace(/^.*presents:\s*/i, "").trim();
  if (!cleaned) cleaned = title;

  // Split on " with ", " w/ ", commas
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
function makeSlug(event: RoyalRoomRawEvent, eventDate: string): string {
  if (event.eventUrl) {
    // Extract slug from URL path, e.g. "/event/some-event-name/" -> "some-event-name"
    const match = event.eventUrl.match(/\/([^/]+)\/?$/);
    if (match && match[1]) {
      return match[1];
    }
  }
  // Fallback: slugify the title + date
  return `${event.title}-${eventDate}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

export function createRoyalRoomAdapter(
  config: RoyalRoomConfig = ROYAL_ROOM_CONFIG
): SourceAdapter<RoyalRoomRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      eventContainer: "div.event_listing",
      title: ".wpem-event-title h3.wpem-heading-text",
      dateTime: ".wpem-event-date-time-text",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching Royal Room events page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): RoyalRoomRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Royal Room adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: RoyalRoomRawEvent[] = [];

      $("div.event_listing").each((_i, el) => {
        const $el = $(el);

        const title = $el
          .find(".wpem-event-title h3.wpem-heading-text")
          .text()
          .trim();
        const dateTimeText = $el
          .find(".wpem-event-date-time-text")
          .text()
          .trim();

        // Skip entries without a title or date
        if (!title || !dateTimeText) return;

        const day = $el.find(".wpem-from-date .wpem-date").text().trim() || undefined;
        const month = $el.find(".wpem-from-date .wpem-month").text().trim() || undefined;
        const location =
          $el.find(".wpem-event-location-text").text().trim() || undefined;
        const ticketType =
          $el.find(".wpem-event-ticket-type-text").text().trim() || undefined;

        // Image URL from data-back attribute on banner element
        const imageUrl =
          $el.find(".wpem-event-banner-img").attr("data-back") || undefined;

        // Event detail link
        const eventUrl =
          $el.find("a.wpem-event-action-url").attr("href") || undefined;

        events.push({
          title,
          dateTimeText,
          day,
          month,
          location,
          ticketType,
          imageUrl,
          eventUrl,
        });
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed Royal Room events"
      );
      return events;
    },

    normalize(events: RoyalRoomRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const parsed = parseDateTimeText(e.dateTimeText);
        if (!parsed) {
          logger.warn(
            { title: e.title, dateTimeText: e.dateTimeText },
            "Could not parse event date/time, skipping"
          );
          continue;
        }

        const { eventDate, startTime } = parsed;
        const artists = extractArtists(e.title);

        normalized.push({
          sourceId: `royal-room:${makeSlug(e, eventDate)}`,
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: "The Royal Room",
            city: config.city,
            address: config.address,
          },
          eventDate,
          startTime,
          eventUrl: e.eventUrl,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}
