/**
 * AXS Venue adapter — scrapes event listings from AEG Live / AXS-powered venue websites.
 *
 * Covers multiple Seattle venues that share the same platform:
 *   - The Showbox (showboxpresents.com)
 *   - Showbox SoDo (showboxpresents.com — same site, different venue in listings)
 *   - Neumos (neumos.com)
 *   - Barboza (neumos.com — shares site with Neumos)
 *
 * Each venue page has the same HTML structure:
 *   <h3><a href="/events/detail/{id}">Title</a></h3>
 *   <h4>Support Act</h4> or <p>with Support Act</p>
 *   <p>Date @ Venue Name</p>
 *   <a href="https://www.axs.com/events/{id}/...">Buy Tickets</a>
 *   <img src="https://images.discovery-prod.axs.com/...">
 *
 * The adapter is configured per-site (not per-venue) — a single site like
 * showboxpresents.com lists events for both The Showbox and Showbox SoDo.
 */
import * as cheerio from "cheerio";
import type { SourceAdapter, FetchResult, NormalizedEvent, ScrapeFetchConfig } from "../types";
import type { AxsRawEvent } from "./types";
import { fetchHtmlMultiple } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("axs-venue");

/** Configuration for a single AXS venue site */
export interface AxsVenueConfig {
  /** Adapter name (e.g. "showbox", "neumos") */
  name: string;
  /** Priority for cross-source dedup (venue-direct is high trust) */
  priority: number;
  /** Event listing page URLs to scrape */
  urls: string[];
  /** Default city for events on this site */
  city: string;
}

/** Pre-configured Seattle AXS venue sites */
export const SEATTLE_AXS_VENUES: AxsVenueConfig[] = [
  {
    name: "showbox",
    priority: 7,
    urls: ["https://www.showboxpresents.com/events"],
    city: "Seattle",
  },
  {
    name: "neumos",
    priority: 7,
    urls: ["https://www.neumos.com/events"],
    city: "Seattle",
  },
  {
    name: "barboza",
    priority: 7,
    urls: ["https://www.thebarboza.com/events"],
    city: "Seattle",
  },
];

/**
 * Parse the combined date/venue string from AXS listings.
 *
 * Formats seen:
 *   "Sun, Mar 22, 2026 Show 8:00 PM @ The Showbox"
 *   "Mon, Mar 23, 2026 Doors 7:00 PM / Show 8:00 PM @ Showbox SoDo"
 *   "Sat, Apr 05, 2026 Show 8:00 PM"
 */
function parseDateVenueString(raw: string): {
  dateString: string;
  venueName: string;
  showTime?: string;
  doorsTime?: string;
} {
  // Split on " @ " to separate date/time from venue
  const atSplit = raw.split(" @ ");
  const dateTimePart = atSplit[0].trim();
  const venueName = atSplit.length > 1 ? atSplit[atSplit.length - 1].trim() : "";

  // Extract show time and doors time
  // Handles: "Show 8:00 PM", "Doors 7:00 PM", "Doors: 7:00 PM"
  const showMatch = dateTimePart.match(/Show:?\s+(\d{1,2}:\d{2}\s*[AP]M)/i);
  const doorsMatch = dateTimePart.match(/Doors?:?\s+(\d{1,2}:\d{2}\s*[AP]M)/i);

  // Extract the date portion (everything before "Doors" or "Show")
  const dateString = dateTimePart
    .replace(/\s*(Doors?:?|Show:?)\s+\d{1,2}:\d{2}\s*[AP]M/gi, "")
    .replace(/\s*\/\s*/g, "")
    .trim();

  return {
    dateString,
    venueName,
    showTime: showMatch?.[1],
    doorsTime: doorsMatch?.[1],
  };
}

/**
 * Parse a date string like "Sun, Mar 22, 2026" into ISO format "2026-03-22".
 */
function parseEventDate(dateStr: string): string | null {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().split("T")[0];
  } catch {
    return null;
  }
}

/**
 * Combine a date string and time string into an ISO datetime.
 * e.g. "Sun, Mar 22, 2026" + "8:00 PM" → "2026-03-22T20:00:00"
 */
function combineDateTime(dateStr: string, timeStr: string): string | null {
  try {
    const d = new Date(`${dateStr} ${timeStr}`);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
}

export function createAxsVenueAdapter(
  config: AxsVenueConfig
): SourceAdapter<AxsRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.urls[0],
    selectors: {
      eventCard: "h3 a[href*='/events/detail/']",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { urls: config.urls, venue: config.name },
        "Fetching AXS venue pages"
      );
      return fetchHtmlMultiple(config.urls);
    },

    parse(raw: FetchResult): AxsRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(`AXS adapter expects HTML FetchResult, got "${raw.kind}"`);
      }

      const $ = cheerio.load(raw.body);
      const events: AxsRawEvent[] = [];

      // Each event lives in a div.entry card with this structure:
      //   div.entry
      //     div.thumb > a > img
      //     div.info > div.title > h3 > a (title link)
      //                           > h4 (support acts, may start with "and")
      //                div.date-time-container > span.date, span.time, span.venue
      //     div.buttons > a[href*="axs.com"] (ticket link)
      $("div.entry").each((_i, entry) => {
        try {
          const $card = $(entry);

          // Title from h3 link (Showbox: h3 > a, Neumos: h3.title > a)
          const $link = $card.find("h3 a").first();
          const title = $link.text().trim();
          const detailUrl = $link.attr("href") ?? "";

          if (!title || !detailUrl) return;

          // Support acts from <h4> tags (may have "and " prefix)
          const supportActs: string[] = [];
          $card.find("h4").each((_j, h4) => {
            let text = $(h4).text().trim();
            if (!text) return;
            // Strip leading "and " / "with " / "featuring "
            text = text.replace(/^(and|with|featuring)\s+/i, "").trim();
            if (text) supportActs.push(text);
          });

          // Date extraction — two known formats:
          //
          // Showbox format:
          //   <span class="date">Sun, Mar 22, 2026</span>
          //   <span class="time">Show 8:00 PM</span>
          //   <span class="venue">@ The Showbox</span>
          //
          // Neumos format:
          //   <div class="date" aria-label="March 22 2026">
          //     <span class="m-date__month">Mar </span><span class="m-date__day">22</span>
          //   </div>
          //   <div class="time">Doors: 7:00 PM</div>

          let dateText = "";
          let timeText = "";

          // Try Showbox format first (span.date)
          const $spanDate = $card.find("span.date");
          if ($spanDate.length) {
            dateText = $spanDate.text().trim();
            timeText = $card.find("span.time").text().trim();
          } else {
            // Neumos format: div.date with aria-label
            const $divDate = $card.find("div.date");
            const ariaLabel = $divDate.attr("aria-label") ?? "";
            if (ariaLabel) {
              dateText = ariaLabel; // e.g. "March 22 2026"
            }
            timeText = $card.find("div.time").text().trim();
          }

          // Build a combined date string for downstream parsing
          const dateString = [dateText, timeText].filter(Boolean).join(" ");

          // Venue from <span class="venue"> e.g. "@ The Showbox"
          // Neumos doesn't have this — venue is implicit from the site
          let venueName = $card.find("span.venue").text().trim();
          // Strip leading "@" symbol
          venueName = venueName.replace(/^@\s*/, "").trim();

          // Ticket URL: find AXS link or any ticket link
          let ticketUrl: string | undefined;
          $card.find('a[href*="axs.com/events/"], a.tickets, a.btn-tickets').each((_j, a) => {
            const href = $(a).attr("href");
            if (href && href.startsWith("http")) {
              ticketUrl = href;
            }
          });

          // Image URL
          let imageUrl: string | undefined;
          $card.find("img").each((_j, img) => {
            const src = $(img).attr("src") ?? "";
            if (src.includes("discovery-prod.axs.com") || src.startsWith("http")) {
              imageUrl = src;
            }
          });

          // AXS event ID from ticket URL or detail URL
          const axsIdMatch =
            ticketUrl?.match(/events\/(\d+)/) ??
            detailUrl.match(/detail\/(\d+)/);
          const axsEventId = axsIdMatch?.[1];

          events.push({
            title,
            detailUrl,
            supportActs,
            dateString,
            venueName: venueName || config.name,
            ticketUrl,
            imageUrl,
            axsEventId,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse AXS event card");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed AXS venue events"
      );
      return events;
    },

    normalize(events: AxsRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const parsed = parseDateVenueString(e.dateString);
        const eventDate = parseEventDate(parsed.dateString);

        if (!eventDate) {
          logger.warn(
            { title: e.title, dateString: e.dateString },
            "Could not parse event date, skipping"
          );
          continue;
        }

        // Build artist list: headliner from title + support acts
        const artists: string[] = [e.title];
        for (const act of e.supportActs) {
          // Split on "," or " and " for multi-support
          const parts = act.split(/,\s*|\s+and\s+/i).map((s) => s.trim()).filter(Boolean);
          artists.push(...parts);
        }

        const timeStr = parsed.showTime ?? parsed.doorsTime;
        const startTime = timeStr
          ? combineDateTime(parsed.dateString, timeStr)
          : null;

        normalized.push({
          sourceId: `${config.name}:${e.axsEventId ?? e.detailUrl}`,
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: e.venueName || config.name,
            city: config.city,
          },
          eventDate,
          startTime: startTime ?? undefined,
          eventUrl: e.ticketUrl ?? e.detailUrl,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}
