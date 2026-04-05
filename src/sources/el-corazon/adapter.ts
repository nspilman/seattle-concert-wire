/**
 * El Corazon / The Funhouse adapter — scrapes the shared calendar page
 * at https://www.elcorazonseattle.com/calendar
 *
 * The page embeds event data inside hidden `.ec-col-item` divs that are
 * consumed by a FullCalendar JS widget on the client side. We parse
 * those same divs server-side with Cheerio.
 *
 * Two venues share the calendar:
 *   - El Corazon (main room)
 *   - The Funhouse (side room)
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { ElCorazonRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("el-corazon");

const CALENDAR_URL = "https://www.elcorazonseattle.com/calendar";
const BASE_URL = "https://www.elcorazonseattle.com";

/**
 * Desktop User-Agent header — the site redirects mobile UAs to the homepage.
 */
const DESKTOP_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export interface ElCorazonConfig {
  /** Adapter name */
  name: string;
  /** Priority for cross-source dedup (venue-direct is high trust) */
  priority: number;
  /** Calendar page URL */
  url: string;
  /** Default city for events */
  city: string;
}

/** Default configuration */
export const EL_CORAZON_CONFIG: ElCorazonConfig = {
  name: "el-corazon",
  priority: 7,
  url: CALENDAR_URL,
  city: "Seattle",
};

/**
 * Parse a date string like "March 22, 2026" into ISO format "2026-03-22".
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
 * e.g. "March 22, 2026" + "8:00 pm" -> "2026-03-22T20:00:00.000Z"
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

/**
 * Split a headliners or supports string into individual artist names.
 * Handles comma-separated and " / " separated lists.
 */
function splitArtists(raw: string): string[] {
  if (!raw.trim()) return [];
  return raw
    .split(/,\s*|\s+\/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Generate a stable source ID from an event's detail URL or title + date.
 */
function makeSourceId(event: ElCorazonRawEvent): string {
  if (event.detailUrl) {
    // e.g. "/shows/some-event" -> "some-event"
    const slug = event.detailUrl.replace(/^\/shows\//, "").replace(/^\//, "");
    if (slug) return `el-corazon:${slug}`;
  }
  // Fallback: title + date slug
  const slug = `${event.title}-${event.startDate}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
  return `el-corazon:${slug}`;
}

export function createElCorazonAdapter(
  config: ElCorazonConfig = EL_CORAZON_CONFIG
): SourceAdapter<ElCorazonRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      eventCard: ".ec-col-item",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching El Corazon calendar page");
      return fetchHtml({
        url: config.url,
        headers: {
          "User-Agent": DESKTOP_USER_AGENT,
        },
      });
    },

    parse(raw: FetchResult): ElCorazonRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `El Corazon adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: ElCorazonRawEvent[] = [];

      $(".ec-col-item").each((_i, item) => {
        try {
          const $item = $(item);

          const title = $item.find(".title").text().trim();
          const startDate = $item.find(".start-date").text().trim();
          const endDate = $item.find(".end-date").text().trim();
          const doorsTime = $item.find(".doors-cal").text().trim();
          const showTime = $item.find(".show-time-cal").text().trim();
          const venueName = $item.find(".venue").text().trim();
          const headliners = $item.find(".calendar-headliners").text().trim();
          const supports = $item.find(".calendar-supports").text().trim();
          const detailUrl = $item.find(".webflow-link").attr("href") ?? "";
          const imageUrl = $item.find(".event-image img").attr("src");
          const className = $item.find(".classname").text().trim();

          if (!title || !startDate) return;

          events.push({
            title,
            startDate,
            endDate,
            doorsTime,
            showTime,
            venueName,
            headliners,
            supports,
            detailUrl,
            imageUrl: imageUrl || undefined,
            className: className || undefined,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse El Corazon event card");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed El Corazon events"
      );
      return events;
    },

    normalize(events: ElCorazonRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const eventDate = parseEventDate(e.startDate);

        if (!eventDate) {
          logger.warn(
            { title: e.title, startDate: e.startDate },
            "Could not parse event date, skipping"
          );
          continue;
        }

        // Build artist list: headliners first, then supports
        const artists: string[] = [
          ...splitArtists(e.headliners),
          ...splitArtists(e.supports),
        ];

        // If no headliners were extracted, use the title as fallback
        if (artists.length === 0) {
          artists.push(e.title);
        }

        // Prefer show time, fall back to doors time
        const timeStr = e.showTime || e.doorsTime;
        const startTime = timeStr
          ? combineDateTime(e.startDate, timeStr)
          : null;

        // Build the full event URL
        const eventUrl = e.detailUrl
          ? `${BASE_URL}${e.detailUrl.startsWith("/") ? "" : "/"}${e.detailUrl}`
          : undefined;

        normalized.push({
          sourceId: makeSourceId(e),
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: e.venueName || "El Corazon",
            city: config.city,
          },
          eventDate,
          startTime: startTime ?? undefined,
          eventUrl,
          imageUrl: e.imageUrl,
        });
      }

      return normalized;
    },
  };
}
