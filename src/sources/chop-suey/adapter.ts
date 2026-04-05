/**
 * Chop Suey adapter — parses TicketWeb calendar HTML from
 * https://chopsuey.com/calendar/
 *
 * The page uses the TicketWeb "Event Discovery" WordPress plugin which
 * renders event cards (`.tw-cal-event`) and richer popup dialogs
 * (`.tw-cal-event-popup`) containing show time, doors time, and
 * supporting acts.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { ChopSueyRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("chop-suey");

const CALENDAR_URL = "https://chopsuey.com/calendar/";

export interface ChopSueyConfig {
  /** Adapter name */
  name: string;
  /** Priority for cross-source dedup (venue-direct is high trust) */
  priority: number;
  /** Calendar page URL */
  url: string;
  /** Default city for events */
  city: string;
  /** Venue street address */
  address: string;
}

/** Default configuration */
export const CHOP_SUEY_CONFIG: ChopSueyConfig = {
  name: "chop-suey",
  priority: 7,
  url: CALENDAR_URL,
  city: "Seattle",
  address: "1325 E Madison St, Seattle, WA 98122",
};

/**
 * Extract artists from a Chop Suey event title and supporting acts.
 *
 * Common patterns:
 *   "Artist1 with Artist2"
 *   "Artist1, Artist2, Artist3"
 *   "Artist1 with Artist2, Artist3"
 *   "Presents: Artist Name" (strip prefix)
 */
export function extractArtists(
  title: string,
  supportingActs: string[] = []
): string[] {
  // Strip common prefixes like "Something Presents:"
  let cleaned = title.replace(/^.*presents:\s*/i, "").trim();
  if (!cleaned) cleaned = title;

  // Split on " with ", " w/ ", commas
  const parts = cleaned
    .split(/\s+with\s+|\s+w\/\s+/i)
    .flatMap((part) => part.split(/,\s*/))
    .map((s) => s.trim())
    .filter(Boolean);

  // Merge supporting acts that aren't already in the title-derived list
  const allArtists = parts.length > 0 ? [...parts] : [title];
  for (const act of supportingActs) {
    const trimmed = act.trim();
    if (trimmed && !allArtists.some((a) => a.toLowerCase() === trimmed.toLowerCase())) {
      allArtists.push(trimmed);
    }
  }

  return allArtists;
}

/**
 * Extract a slug from a TicketWeb event URL.
 * Pattern: /tm-event/{slug}/ -> slug
 */
function extractSlug(url: string): string | undefined {
  const match = url.match(/\/tm-event\/([^/]+)\/?$/);
  return match?.[1];
}

/**
 * Detect ticket status from button CSS classes.
 */
function parseTicketStatus(
  classes: string
): "onsale" | "soldout" | "cancelled" | undefined {
  if (classes.includes("tw_cancelled")) return "cancelled";
  if (classes.includes("tw_soldout")) return "soldout";
  if (classes.includes("tw_onsale")) return "onsale";
  return undefined;
}

/**
 * Parse a date string like "Saturday, April 12, 2026" into ISO YYYY-MM-DD.
 */
function parseDateToISO(dateStr: string): string | undefined {
  // Remove day-of-week prefix if present (e.g. "Saturday, April 12, 2026")
  const cleaned = dateStr.replace(/^\w+,\s*/, "").trim();
  const parsed = new Date(cleaned);
  if (isNaN(parsed.getTime())) return undefined;
  // Format as YYYY-MM-DD
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Build an ISO datetime string from a date (YYYY-MM-DD) and time string ("8:00 PM").
 */
function buildISODateTime(
  dateISO: string,
  timeStr: string
): string | undefined {
  const match = timeStr.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return undefined;
  let hours = parseInt(match[1], 10);
  const minutes = match[2];
  const ampm = match[3].toUpperCase();
  if (ampm === "PM" && hours !== 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  return `${dateISO}T${String(hours).padStart(2, "0")}:${minutes}:00`;
}

export function createChopSueyAdapter(
  config: ChopSueyConfig = CHOP_SUEY_CONFIG
): SourceAdapter<ChopSueyRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      eventCard: ".tw-plugin-calendar-list .tw-cal-event",
      eventPopup: ".tw-cal-event-popup",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching Chop Suey calendar page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): ChopSueyRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Chop Suey adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: ChopSueyRawEvent[] = [];

      // Build a map of popup dialogs keyed by event ID for richer data
      const popups = new Map<
        string,
        {
          showTime?: string;
          doorsTime?: string;
          supportingActs: string[];
          ticketStatus?: "onsale" | "soldout" | "cancelled";
        }
      >();

      $(".tw-cal-event-popup").each((_i, el) => {
        const popup = $(el);
        const popupId = popup.attr("id") ?? "";
        // Extract event ID from popup id pattern: "tw-event-dialog-{id}"
        const idMatch = popupId.match(/tw-event-dialog-(.+)/);
        const eventId = idMatch?.[1];
        if (!eventId) return;

        const showTime = popup.find(".tw-event-time-complete").text().trim() || undefined;
        const doorsTime = popup.find(".tw-event-door-time-complete").text().trim() || undefined;

        const supportingActs: string[] = [];
        popup.find(".tw-attractions span").each((_j, span) => {
          const act = $(span).text().trim();
          if (act) supportingActs.push(act);
        });

        const buyBtn = popup.find(".tw-buy-tix-btn");
        const ticketStatus = buyBtn.length
          ? parseTicketStatus(buyBtn.attr("class") ?? "")
          : undefined;

        popups.set(eventId, { showTime, doorsTime, supportingActs, ticketStatus });
      });

      // Parse event cards from the calendar list
      $(".tw-plugin-calendar-list .tw-cal-event").each((_i, el) => {
        const card = $(el);

        const titleEl = card.find(".tw-name a");
        const title = titleEl.text().trim();
        if (!title) return;

        const date = card.find(".tw-event-date").text().trim();
        if (!date) return;

        const href = titleEl.attr("href") ?? "";
        const url = href || undefined;
        const slug = href ? extractSlug(href) : undefined;

        const imgEl = card.find(".tw-image img");
        const imageUrl = imgEl.attr("src") || undefined;

        // Try to find matching popup for richer data
        // The card may have a data attribute or we match by slug
        const cardId = card.attr("data-event-id") ?? slug ?? "";
        const popupData = popups.get(cardId);

        const event: ChopSueyRawEvent = {
          title,
          date,
          url,
          slug,
          imageUrl,
          showTime: popupData?.showTime,
          doorsTime: popupData?.doorsTime,
          supportingActs: popupData?.supportingActs ?? [],
          ticketStatus: popupData?.ticketStatus,
        };

        events.push(event);
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed Chop Suey events"
      );
      return events;
    },

    normalize(events: ChopSueyRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const eventDate = parseDateToISO(e.date);
        if (!eventDate) {
          logger.warn(
            { title: e.title, date: e.date },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.title, e.supportingActs);

        const startTime = e.showTime
          ? buildISODateTime(eventDate, e.showTime)
          : undefined;

        const sourceId = `chop-suey:${e.slug ?? e.title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "")}`;

        normalized.push({
          sourceId,
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: "Chop Suey",
            city: config.city,
            address: config.address,
          },
          eventDate,
          startTime,
          eventUrl: e.url,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}
