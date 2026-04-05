/**
 * Tractor Tavern adapter — scrapes event listings from tractortavern.com/calendar.
 *
 * The calendar page uses a TicketWeb-powered event listing widget.
 * Each event card sits in a `.flexmedia--artistevents` container and contains:
 *   - Title as a link to the TicketWeb event page
 *   - Date/time in a `.timedview-cityheader` span (e.g. "Mar 22 @ 08:00 PM")
 *   - Price in `.artistseventsprice`
 *   - Age restriction in `.artistseventsagelimit`
 *   - Ticket button linking to ticketweb.com
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { TractorTavernRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("tractor-tavern");

const CALENDAR_URL = "https://www.tractortavern.com/calendar";
const VENUE_NAME = "Tractor Tavern";
const CITY = "Seattle";
const PRIORITY = 7; // venue-direct

/**
 * Parse artists from a Tractor Tavern event title.
 *
 * Common patterns:
 *   "Hard Maybe w/ Left on Tenth & Mr. Vale's Math Class"
 *   "The Lowdown Drifters, Ian Jones, Joel Gibson Jr."
 *   "Anna Moss (of Handmade Moments) w/ Laurie Shook & Sari Jordan"
 *   "SOLD OUT! Corb Lund w/ Branson Anderson"
 *   "KEXP Presnts: Marissa Nadler w/ Anand Wilder (partially seated)"
 */
function parseArtists(title: string): string[] {
  // Strip prefixes like "SOLD OUT!", "SECOND SHOW ADDED!", "KEXP Presents:",
  // "An Evening With", "A Night With"
  let cleaned = title
    .replace(/^(SOLD OUT!?\s*)/i, "")
    .replace(/^(SECOND SHOW ADDED!?\s*)/i, "")
    .replace(/^[^:]+Pres[e]?nts?:\s*/i, "")
    .replace(/^(an\s+(intimate\s+)?evening\s+(with|w\/)\s+)/i, "")
    .replace(/^(a\s+night\s+(with|w\/)\s+)/i, "")
    .trim();

  // Remove parenthetical notes like "(partially seated)" but keep "(of Handmade Moments)"
  cleaned = cleaned.replace(/\s*\((?!of\b)[^)]*\)\s*/gi, " ").trim();

  // Split on " w/ ", " with ", then on ", " and " & "
  const parts = cleaned.split(/\s+w\/\s+|\s+with\s+/i);
  const artists: string[] = [];

  for (const part of parts) {
    // Further split on comma or ampersand for multi-artist lists
    const subParts = part
      .split(/,\s+|\s+&\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    artists.push(...subParts);
  }

  return artists;
}

/**
 * Parse the date/time string into an ISO date and optional ISO datetime.
 *
 * Input format: "Mar 22 @ 08:00 PM"
 * We need to infer the year since the calendar doesn't include it.
 */
function parseDateTimeString(raw: string): {
  eventDate: string | null;
  startTime: string | null;
} {
  // Match "Mon DD @ HH:MM AM/PM" pattern
  const match = raw.match(
    /(\w{3})\s+(\d{1,2})\s+@\s+(\d{1,2}:\d{2}\s*[AP]M)/i
  );
  if (!match) {
    return { eventDate: null, startTime: null };
  }

  const [, monthAbbr, day, time] = match;

  // Map month abbreviation to zero-padded month number
  const monthMap: Record<string, string> = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04",
    May: "05", Jun: "06", Jul: "07", Aug: "08",
    Sep: "09", Oct: "10", Nov: "11", Dec: "12",
  };
  const monthNum = monthMap[monthAbbr];
  if (!monthNum) {
    return { eventDate: null, startTime: null };
  }

  const dayPadded = day.padStart(2, "0");

  // Infer year: use current year, but if the month is in the past, use next year
  const now = new Date();
  const currentYear = now.getFullYear();

  // Validate the date parses at all
  const testDate = new Date(`${monthAbbr} ${day}, ${currentYear} ${time}`);
  if (isNaN(testDate.getTime())) {
    return { eventDate: null, startTime: null };
  }

  // If the date is more than 30 days in the past, assume next year
  let year = currentYear;
  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  if (testDate < thirtyDaysAgo) {
    year = currentYear + 1;
  }

  // Convert 12-hour time to 24-hour for ISO format
  const timeMatch = time.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!timeMatch) {
    return { eventDate: null, startTime: null };
  }
  let hours = parseInt(timeMatch[1], 10);
  const minutes = timeMatch[2];
  const ampm = timeMatch[3].toUpperCase();
  if (ampm === "PM" && hours !== 12) hours += 12;
  if (ampm === "AM" && hours === 12) hours = 0;
  const hoursPadded = String(hours).padStart(2, "0");

  const eventDate = `${year}-${monthNum}-${dayPadded}`;
  const startTime = `${eventDate}T${hoursPadded}:${minutes}:00`;

  return { eventDate, startTime };
}

export function createTractorTavernAdapter(): SourceAdapter<TractorTavernRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: CALENDAR_URL,
    selectors: {
      eventCard: ".flexmedia--artistevents",
    },
  };

  return {
    name: "tractor-tavern",
    priority: PRIORITY,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: CALENDAR_URL }, "Fetching Tractor Tavern calendar");
      return fetchHtml({ url: CALENDAR_URL });
    },

    parse(raw: FetchResult): TractorTavernRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Tractor Tavern adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: TractorTavernRawEvent[] = [];

      $(".flexmedia--artistevents").each((_i, card) => {
        try {
          const $card = $(card);

          // Title: .artisteventsname is the real class, fallback to .flexmedia--artist__title
          const title =
            $card.find(".artisteventsname").first().text().trim() ||
            $card.find(".flexmedia--artist__title").first().text().trim() ||
            $card.find('a[href*="ticketweb.com"]').first().text().trim();

          if (!title) return;

          // Date/time: .artisteventstime is the real class, fallback to .timedview-cityheader
          const dateTimeString =
            $card.find(".artisteventstime").text().trim() ||
            $card.find(".timedview-cityheader").text().trim();

          // Price
          const price =
            $card.find(".artistseventsprice").text().trim() || undefined;

          // Age restriction
          const ageRestriction =
            $card.find(".artistseventsagelimit").text().trim() || undefined;

          // Ticket URL from ticketweb.com links
          let ticketUrl: string | undefined;
          $card.find('a[href*="ticketweb.com"]').each((_j, a) => {
            const href = $(a).attr("href");
            if (href) ticketUrl = href;
          });

          // Extract TicketWeb event ID from URL
          const ticketWebEventId =
            ticketUrl?.match(/\/(\d{8,})/)?.[1] ?? undefined;

          // Image: stored as background-image on .background-wrapper anchor, not <img>
          let imageUrl: string | undefined;
          const bgStyle = $card.find(".background-wrapper").attr("style") ?? "";
          const bgMatch = bgStyle.match(/url\(['"]?([^'")\s]+)['"]?\)/);
          if (bgMatch) {
            imageUrl = bgMatch[1];
          }
          // Fallback to <img> tags
          if (!imageUrl) {
            $card.find("img").each((_j, img) => {
              const src = $(img).attr("src") ?? "";
              if (src.startsWith("http")) imageUrl = src;
            });
          }

          events.push({
            title,
            dateTimeString,
            price,
            ageRestriction,
            ticketUrl,
            ticketWebEventId,
            imageUrl,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse Tractor Tavern event card");
        }
      });

      logger.info(
        { count: events.length },
        "Parsed Tractor Tavern events"
      );
      return events;
    },

    normalize(events: TractorTavernRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const { eventDate, startTime } = parseDateTimeString(e.dateTimeString);

        if (!eventDate) {
          logger.warn(
            { title: e.title, dateTimeString: e.dateTimeString },
            "Could not parse event date, skipping"
          );
          continue;
        }

        const artists = parseArtists(e.title);

        // Build description from price and age restriction
        const descParts: string[] = [];
        if (e.price) descParts.push(e.price);
        if (e.ageRestriction) descParts.push(e.ageRestriction);

        normalized.push({
          sourceId: `tractor-tavern:${e.ticketWebEventId ?? e.title}`,
          sourceName: "tractor-tavern",
          title: e.title,
          artists,
          venue: {
            name: VENUE_NAME,
            city: CITY,
          },
          eventDate,
          startTime: startTime ?? undefined,
          eventUrl: e.ticketUrl,
          description: descParts.length > 0 ? descParts.join(" | ") : undefined,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}

// Export helpers for testing
export { parseArtists, parseDateTimeString };
