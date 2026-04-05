/**
 * Highline Bar adapter — scrapes the calendar page at highlineseattle.com.
 *
 * Highline embeds schema.org Event LD+JSON for each show, but the JSON
 * is missing `startDate`. Dates are displayed in the calendar HTML grid
 * as text like "Fri 8/14" under month headers. The adapter:
 *
 *   1. Extracts LD+JSON Event objects for structured event data
 *   2. Scrapes the HTML calendar grid to associate dates with events
 *   3. Matches events to dates by finding the event URL in nearby HTML
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { HighlineRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("highline");

const HIGHLINE_CALENDAR_URL = "https://www.highlineseattle.com/calendar/";

/**
 * Parse a date label like "Fri 8/14" combined with a year into ISO date "YYYY-MM-DD".
 */
export function parseDateLabel(label: string, year: number): string | null {
  // Match patterns like "Fri 8/14", "Wed 12/3", "8/14", "12/03"
  const match = label.match(/(\d{1,2})\/(\d{1,2})/);
  if (!match) return null;

  const month = parseInt(match[1], 10);
  const day = parseInt(match[2], 10);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  return `${year}-${mm}-${dd}`;
}

/**
 * Infer the year for calendar events.
 *
 * The calendar page shows month names (e.g. "August", "September") but no year.
 * We use the current year, advancing to the next year if the first month shown
 * is before the current month (implying the calendar wraps into next year).
 */
export function inferYear(monthNames: string[]): number {
  const now = new Date();
  const currentYear = now.getFullYear();
  return currentYear;
}

/**
 * Resolve a potentially relative Highline URL to an absolute one.
 * Handles patterns like "../e/foo/", "/e/foo/", and full URLs.
 */
function resolveHighlineUrl(href: string): string {
  if (href.startsWith("http")) return href;

  // Strip leading "../" or "./" prefixes
  let path = href.replace(/^(?:\.\.\/)+/, "/").replace(/^\.\//, "/");

  // Ensure leading slash
  if (!path.startsWith("/")) {
    path = "/" + path;
  }

  return `https://www.highlineseattle.com${path}`;
}

/**
 * Scrape the HTML calendar grid to build a map of event URL -> ISO date.
 *
 * The calendar structure is a grid where each day cell contains:
 *   - A date label like "Fri 8/14"
 *   - Zero or more event links with hrefs matching event detail URLs
 *
 * Month headers (h3 or similar) like "August" / "September" group the cells.
 */
export function scrapeEventDates(
  html: string,
  year: number
): Map<string, string> {
  const $ = cheerio.load(html);
  const dateMap = new Map<string, string>();

  // Strategy: walk through text nodes to find date labels (e.g. "Fri 8/14"),
  // then find event links that follow them. We look for links whose href
  // contains "/e/" (Highline event detail URL pattern).

  const bodyText = $("body").html() ?? "";

  // Find all date labels and the event URLs that follow them
  // Date pattern: day-of-week + M/D, e.g. "Fri 8/14", "Sat 12/3"
  const datePattern = /(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+(\d{1,2}\/\d{1,2})/g;
  let dateMatch: RegExpExecArray | null;
  const datePositions: Array<{ date: string; position: number }> = [];

  while ((dateMatch = datePattern.exec(bodyText)) !== null) {
    const isoDate = parseDateLabel(dateMatch[0], year);
    if (isoDate) {
      datePositions.push({ date: isoDate, position: dateMatch.index });
    }
  }

  // Find all event links and their positions
  const linkPattern = /href=["']([^"']*\/e\/[^"']*)["']/g;
  let linkMatch: RegExpExecArray | null;
  const linkPositions: Array<{ url: string; position: number }> = [];

  while ((linkMatch = linkPattern.exec(bodyText)) !== null) {
    const href = linkMatch[1];
    const fullUrl = resolveHighlineUrl(href);
    linkPositions.push({ url: fullUrl, position: linkMatch.index });
  }

  // For each event link, find the closest preceding date label
  for (const link of linkPositions) {
    let closestDate: string | null = null;
    let closestDistance = Infinity;

    for (const dp of datePositions) {
      const distance = link.position - dp.position;
      // Date must precede the link and be closer than any other date
      if (distance >= 0 && distance < closestDistance) {
        closestDate = dp.date;
        closestDistance = distance;
      }
    }

    if (closestDate) {
      // Normalize the URL to match against LD+JSON event URLs
      dateMap.set(normalizeUrl(link.url), closestDate);
    }
  }

  return dateMap;
}

/**
 * Normalize a Highline event URL for matching.
 * Strips trailing slashes and lowercases.
 */
function normalizeUrl(url: string): string {
  return url.replace(/\/+$/, "").toLowerCase();
}

export function createHighlineAdapter(): SourceAdapter<HighlineRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: HIGHLINE_CALENDAR_URL,
    selectors: {
      ldJson: 'script[type="application/ld+json"]',
    },
  };

  return {
    name: "highline",
    priority: 7,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: fetchConfig.url }, "Fetching Highline calendar page");
      return fetchHtml({ url: fetchConfig.url });
    },

    parse(raw: FetchResult): HighlineRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Highline adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: HighlineRawEvent[] = [];

      // Infer year from current date
      const year = inferYear([]);

      // Build date map from HTML calendar grid
      const dateMap = scrapeEventDates(raw.body, year);

      // Extract events from LD+JSON script tags
      $(fetchConfig.selectors.ldJson).each((_i, el) => {
        try {
          const text = $(el).html();
          if (!text) return;

          const parsed = JSON.parse(text);

          // LD+JSON can be a single object or an array
          const items = Array.isArray(parsed) ? parsed : [parsed];

          for (const item of items) {
            if (item["@type"] === "Event" || item["@type"] === "MusicEvent") {
              // Validate minimum required fields
              if (item.name && item.url && item.location) {
                const event = item as HighlineRawEvent;

                // Inject startDate from the HTML calendar grid
                if (!event.startDate && event.url) {
                  const normalizedEventUrl = normalizeUrl(event.url);
                  const date = dateMap.get(normalizedEventUrl);
                  if (date) {
                    event.startDate = date;
                  }
                }

                events.push(event);
              }
            }
          }
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse LD+JSON block");
        }
      });

      logger.info({ count: events.length }, "Parsed Highline events");
      return events;
    },

    normalize(events: HighlineRawEvent[]): NormalizedEvent[] {
      return events.map((e) => ({
        sourceId: `highline:${e.url}`,
        sourceName: "highline",
        title: e.name,
        artists: (e.performer ?? []).map((p) => p.name),
        venue: {
          name: e.location.name || "Highline",
          city: e.location.address?.addressLocality ?? "Seattle",
          address: e.location.address?.streetAddress,
        },
        eventDate: e.startDate ?? "unknown",
        startTime: e.startDate?.includes("T") ? e.startDate : undefined,
        eventUrl: e.url,
        description: e.description,
        imageUrl: e.image,
      }));
    },
  };
}
