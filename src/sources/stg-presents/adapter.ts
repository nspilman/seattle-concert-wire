/**
 * STG Presents adapter — parses LD+JSON event blocks from the calendar page
 * at https://stgpresents.org/calendar
 *
 * The MEC (Modern Events Calendar) plugin embeds one LD+JSON
 * `@type: "Event"` script tag per event, right after each `<article>`.
 * These contain startDate, location (venue + address), offers (URL), etc.
 *
 * We also extract the title from the adjacent `<article>` HTML and
 * the time from the `.details` section, since the LD+JSON doesn't
 * include time or a clean title.
 *
 * STG operates: Paramount Theatre, Moore Theatre, Neptune Theatre, Kerry Hall.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { StgRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("stg-presents");

const CALENDAR_URL = "https://stgpresents.org/calendar";

export interface StgPresentsConfig {
  name: string;
  priority: number;
  url: string;
  city: string;
}

export const STG_PRESENTS_CONFIG: StgPresentsConfig = {
  name: "stg-presents",
  priority: 6,
  url: CALENDAR_URL,
  city: "Seattle",
};

/**
 * Extract artists from an STG event title.
 */
function extractArtists(title: string): string[] {
  let cleaned = title
    .replace(/^an\s+(intimate\s+)?evening\s+(with|w\/)\s+/i, "")
    .replace(/^a\s+night\s+(with|w\/)\s+/i, "")
    .replace(/^live:\s*/i, "")
    .trim();

  // Remove tour name after colon/dash
  const colonMatch = cleaned.match(
    /^(.+?)\s*[:–—]\s*(?:the\s+)?.*(?:tour|live|concert|experience|celebration)/i
  );
  if (colonMatch) {
    cleaned = colonMatch[1].trim();
  }

  const withParts = cleaned.split(/\s+(?:with|w\/)\s+/i);
  const artists: string[] = [];

  for (const part of withParts) {
    const subArtists = part
      .split(/,\s*|\s+&\s+|\s+and\s+/i)
      .map((s) => s.trim())
      .filter(Boolean);
    artists.push(...subArtists);
  }

  return artists.length > 0 ? artists : [title];
}

/**
 * Generate a stable source ID from the event URL or title + date.
 */
function makeSourceId(event: StgRawEvent): string {
  if (event.eventUrl) {
    try {
      const url = new URL(event.eventUrl);
      const slug = url.pathname
        .replace(/^\/events\//, "")
        .replace(/^\/calendar\//, "")
        .replace(/^\//, "")
        .replace(/\/$/, "");
      if (slug) return `stg-presents:${slug}`;
    } catch {
      // fall through
    }
  }
  const slug = `${event.title}-${event.startDate}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `stg-presents:${slug}`;
}

/**
 * Try to parse potentially malformed LD+JSON.
 * The STG site has newlines inside string values (e.g. image field).
 */
function tryParseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    // Fix: collapse internal newlines within JSON string values
    const fixed = text.replace(/\n\s*/g, " ").trim();
    try {
      return JSON.parse(fixed);
    } catch {
      return null;
    }
  }
}

/**
 * Strip HTML entities and tags from description text.
 */
function cleanDescription(desc: string): string {
  return desc
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#8217;/g, "'")
    .replace(/&#8220;/g, '"')
    .replace(/&#8221;/g, '"')
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function createStgPresentsAdapter(
  config: StgPresentsConfig = STG_PRESENTS_CONFIG
): SourceAdapter<StgRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      ldJson: 'script[type="application/ld+json"]',
      eventArticle: ".mec-event-article",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching STG Presents calendar page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): StgRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `STG Presents adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: StgRawEvent[] = [];
      const seen = new Set<string>();

      // Parse LD+JSON blocks for event data
      $('script[type="application/ld+json"]').each((_i, el) => {
        try {
          const text = $(el).html();
          if (!text) return;

          const data = tryParseJson(text);
          if (!data || data["@type"] !== "Event") return;

          const title = extractTitleFromDescription(data.description) || "";
          const startDate = data.startDate || "";

          if (!title || !startDate) return;

          // Dedupe by URL (some events appear multiple times for multi-day runs)
          const url = data.offers?.url || "";
          const dedupeKey = `${url || title}:${startDate}`;
          if (seen.has(dedupeKey)) return;
          seen.add(dedupeKey);

          // Extract time from the adjacent article if available
          const $article = $(el).prev("article.mec-event-article");
          let startTime: string | undefined;
          if ($article.length) {
            const timeText = $article
              .find(".details li")
              .eq(1)
              .find("span")
              .first()
              .text()
              .trim();
            if (timeText && /\d/.test(timeText)) {
              startTime = timeText;
            }
          }

          // Get image from LD+JSON or article
          let imageUrl = (data.location?.image || "").trim();
          if (!imageUrl || imageUrl === "") {
            const articleImg = $article.find("img").attr("data-src") || $article.find("img").attr("src");
            if (articleImg && !articleImg.startsWith("data:")) {
              imageUrl = articleImg;
            }
          }

          const venueName = data.location?.name || "";
          const venueAddress = data.location?.address || "";
          const description = data.description
            ? cleanDescription(data.description)
            : undefined;

          events.push({
            title,
            startDate,
            endDate: data.endDate,
            venueName,
            venueAddress: venueAddress || undefined,
            eventUrl: url || undefined,
            imageUrl: imageUrl || undefined,
            description: description || undefined,
            startTime,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse STG LD+JSON block");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed STG Presents events"
      );
      return events;
    },

    normalize(events: StgRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        // startDate is already YYYY-MM-DD from LD+JSON
        const eventDate = e.startDate;

        if (!/^\d{4}-\d{2}-\d{2}/.test(eventDate)) {
          logger.warn(
            { title: e.title, startDate: e.startDate },
            "Invalid date format, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.title);

        // Build ISO start time
        let startTime: string | undefined;
        if (e.startTime) {
          try {
            const d = new Date(`${eventDate} ${e.startTime}`);
            if (!isNaN(d.getTime())) {
              startTime = d.toISOString();
            }
          } catch {
            // ignore
          }
        }

        normalized.push({
          sourceId: makeSourceId(e),
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: e.venueName || "STG Presents",
            city: config.city,
            address: e.venueAddress,
          },
          eventDate: eventDate.slice(0, 10),
          startTime,
          eventUrl: e.eventUrl,
          description: e.description,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}

/**
 * Extract a clean title from the STG LD+JSON description field.
 *
 * STG puts the event name inside `<h1>` tags in the description:
 *   "STG Presents <h1>Artist Name</h1> Some other text..."
 *
 * Falls back to the whole description (truncated) if no h1 found.
 */
function extractTitleFromDescription(desc: string | undefined): string {
  if (!desc) return "";

  // Try to find h1 content (HTML-encoded)
  const h1Match = desc.match(/&lt;h1&gt;\s*(.*?)\s*&lt;\/h1&gt;/i);
  if (h1Match) {
    return cleanDescription(h1Match[1]);
  }

  // Try actual HTML h1
  const htmlH1Match = desc.match(/<h1[^>]*>\s*(.*?)\s*<\/h1>/i);
  if (htmlH1Match) {
    return cleanDescription(htmlH1Match[1]);
  }

  // Fallback: strip "STG" prefix and use first sentence
  const cleaned = cleanDescription(desc);
  const stripped = cleaned.replace(/^STG\s+(Presents\s+)?/i, "").trim();
  const firstSentence = stripped.split(/[.!?]/)[0]?.trim();
  return firstSentence?.slice(0, 100) || "";
}
