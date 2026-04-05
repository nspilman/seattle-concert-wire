/**
 * Nectar Lounge / Hidden Hall adapter — scrapes the shared events page
 * at https://nectarlounge.com/events/
 *
 * The page uses a WordPress plugin with `.sg-events` widget that lists
 * events grouped by venue:
 *   - Nectar Lounge (data-group-id="2463")
 *   - Hidden Hall (data-group-id="748")
 *
 * Each event card contains title, date parts (month/day/year), start time,
 * venue name, ticket link, and age restriction.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { NectarRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("nectar-lounge");

const EVENTS_URL = "https://nectarlounge.com/events/";

export interface NectarLoungeConfig {
  /** Adapter name */
  name: string;
  /** Priority for cross-source dedup (venue-direct is high trust) */
  priority: number;
  /** Events page URL */
  url: string;
  /** Default city for events */
  city: string;
}

/** Default configuration */
export const NECTAR_LOUNGE_CONFIG: NectarLoungeConfig = {
  name: "nectar-lounge",
  priority: 7,
  url: EVENTS_URL,
  city: "Seattle",
};

/**
 * Map three-letter month abbreviation to zero-padded month number.
 */
const MONTH_MAP: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04",
  MAY: "05", JUN: "06", JUL: "07", AUG: "08",
  SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

/**
 * Build an ISO date string from month abbreviation, day, and year.
 * Returns null if any part is missing or invalid.
 */
function buildEventDate(month: string, day: string, year: string): string | null {
  const monthNum = MONTH_MAP[month.toUpperCase()];
  if (!monthNum || !day || !year) return null;

  const dayPadded = day.padStart(2, "0");
  const dateStr = `${year}-${monthNum}-${dayPadded}`;

  // Validate the date is real
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;

  return dateStr;
}

/**
 * Parse a 12-hour time string like "8:00 PM" into ISO time portion "T20:00:00".
 */
function parseTime(timeStr: string): string | null {
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return null;

  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = match[3].toUpperCase();

  if (ampm === "PM" && hours !== 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;

  return `T${String(hours).padStart(2, "0")}:${minutes}:00`;
}

/**
 * Split an event title into individual artist names.
 *
 * Common Nectar Lounge patterns:
 *   "Polyrhythmics w/ The Seshen"
 *   "Soulive, Lettuce, Greyboy Allstars"
 *   "DJ Shadow with Cut Chemist"
 *   "Artist1, Artist2 w/ Artist3"
 */
function parseArtists(title: string): string[] {
  if (!title.trim()) return [];

  // Split on " w/ " or " with " (case-insensitive)
  const parts = title.split(/\s+w\/\s+|\s+with\s+/i);
  const artists: string[] = [];

  for (const part of parts) {
    // Further split on comma-separated lists
    const subParts = part
      .split(/,\s*/)
      .map((s) => s.trim())
      .filter(Boolean);
    artists.push(...subParts);
  }

  return artists;
}

/**
 * Generate a stable source ID from the event URL or title + date.
 */
function makeSourceId(event: NectarRawEvent): string {
  // Try to extract slug from event URL
  if (event.eventUrl) {
    const match = event.eventUrl.match(/\/events\/([^/]+)\/?$/);
    if (match && match[1]) {
      return `nectar-lounge:${match[1].replace(/\/$/, "")}`;
    }
  }

  // Fallback: title + date slug
  const slug = `${event.title}-${event.year}-${event.month}-${event.day}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `nectar-lounge:${slug}`;
}

export function createNectarLoungeAdapter(
  config: NectarLoungeConfig = NECTAR_LOUNGE_CONFIG
): SourceAdapter<NectarRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      eventCard: ".sg-events__event",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching Nectar Lounge events page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): NectarRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Nectar Lounge adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: NectarRawEvent[] = [];

      $(".sg-events__event").each((_i, el) => {
        try {
          const $el = $(el);

          const title = $el.find(".sg-events__event-title-link").text().trim();
          const month = $el.find(".sg-events__event-month").text().trim();
          const day = $el.find(".sg-events__event-day").text().trim();
          const year = $el.find(".sg-events__event-year").text().trim();
          const startTime = $el.find(".sg-events__event-start").text().trim();
          const venueName = $el.find(".sg-events__event-venue-name").text().trim();
          const ageRestriction = $el.find(".sg-events__event-age-restriction").text().trim() || undefined;
          const ticketUrl = $el.find(".sg-events__event-ticket-link").attr("href") || undefined;
          const eventUrl = $el.find(".sg-events__event-title-link").attr("href") || undefined;

          // Skip events without a title or without date parts
          if (!title) return;
          if (!month || !day || !year) return;

          events.push({
            title,
            month,
            day,
            year,
            startTime,
            venueName,
            ageRestriction,
            ticketUrl,
            eventUrl,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse Nectar Lounge event card");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed Nectar Lounge events"
      );
      return events;
    },

    normalize(events: NectarRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const eventDate = buildEventDate(e.month, e.day, e.year);

        if (!eventDate) {
          logger.warn(
            { title: e.title, month: e.month, day: e.day, year: e.year },
            "Could not build event date, skipping"
          );
          continue;
        }

        const artists = parseArtists(e.title);

        // If no artists were extracted, use the title as fallback
        if (artists.length === 0) {
          artists.push(e.title);
        }

        // Build ISO start time from date + time
        const timePart = e.startTime ? parseTime(e.startTime) : null;
        const startTime = timePart ? `${eventDate}${timePart}` : undefined;

        // Build description from age restriction
        const description = e.ageRestriction || undefined;

        normalized.push({
          sourceId: makeSourceId(e),
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: e.venueName || "Nectar Lounge",
            city: config.city,
          },
          eventDate,
          startTime,
          eventUrl: e.eventUrl || e.ticketUrl,
          description,
        });
      }

      return normalized;
    },
  };
}

// Export helpers for testing
export { parseArtists, buildEventDate, parseTime };
