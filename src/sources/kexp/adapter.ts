/**
 * KEXP adapter — scrapes event listings from
 * https://kexp.org/events/kexp-events/
 *
 * The page is a Django/Aldryn CMS site with server-rendered HTML.
 * Each event article contains an `.addeventatc` element with structured
 * date/time spans, which we prefer over the display-formatted h3/h5 text.
 */
import * as cheerio from "cheerio";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ScrapeFetchConfig,
} from "../types";
import type { KexpRawEvent } from "./types";
import { fetchHtml } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("kexp");

const EVENTS_URL = "https://kexp.org/events/kexp-events/";
const KEXP_BASE = "https://kexp.org";

export interface KexpConfig {
  name: string;
  priority: number;
  url: string;
  city: string;
  defaultVenue: string;
  address: string;
}

export const KEXP_CONFIG: KexpConfig = {
  name: "kexp",
  priority: 6,
  url: EVENTS_URL,
  city: "Seattle",
  defaultVenue: "KEXP",
  address: "472 1st Ave N, Seattle, WA 98109",
};

/**
 * Extract artist names from a KEXP event title.
 *
 * Common patterns to strip:
 *   - "LIVE on KEXP" suffix
 *   - "(OPEN TO THE PUBLIC)" suffix
 *   - "Presents:" or "KEXP Presents:" prefix
 *   - "with" separators between artists
 */
export function extractArtists(title: string): string[] {
  let cleaned = title
    .replace(/\s*\(OPEN TO THE PUBLIC\)/gi, "")
    .replace(/\s*LIVE on KEXP/gi, "")
    .replace(/^.*?presents:\s*/i, "")
    .trim();

  if (!cleaned) cleaned = title.trim();

  const parts = cleaned
    .split(/\s+with\s+|\s+w\/\s+/i)
    .flatMap((part) => part.split(/,\s*/))
    .map((s) => s.trim())
    .filter(Boolean);

  return parts.length > 0 ? parts : [title.trim()];
}

/**
 * Extract a slug from a KEXP event URL path for use as a stable source ID.
 * e.g. "/events/kexp-events/six-degrees-week-2026/" -> "six-degrees-week-2026"
 */
function extractSlug(eventUrl: string): string {
  const match = eventUrl.match(/\/([^/]+)\/?$/);
  return match?.[1] ?? eventUrl.replace(/[^a-z0-9]+/gi, "-").toLowerCase();
}

/**
 * Parse a KEXP addeventatc datetime string into an ISO datetime.
 * Input format: "MM/DD/YYYY HH:mm" (24h)
 * Output format: "YYYY-MM-DDTHH:mm:00"
 */
export function parseKexpDatetime(
  datetime: string,
  _timezone: string
): { date: string; iso: string } | null {
  const match = datetime.match(
    /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/
  );
  if (!match) return null;

  const [, month, day, year, hour, minute] = match;
  const date = `${year}-${month}-${day}`;
  const iso = `${date}T${hour}:${minute}:00`;
  return { date, iso };
}

/**
 * Strip HTML tags from a description string.
 */
function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, "").trim();
}

export function createKexpAdapter(
  config: KexpConfig = KEXP_CONFIG
): SourceAdapter<KexpRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: config.url,
    selectors: {
      event: "article.aldryn-events-article",
      addeventatc: ".addeventatc",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: config.url }, "Fetching KEXP events page");
      return fetchHtml({ url: config.url });
    },

    parse(raw: FetchResult): KexpRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `KEXP adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: KexpRawEvent[] = [];

      $("article.aldryn-events-article").each((_i, el) => {
        try {
          const $el = $(el);

          // Prefer structured data from .addeventatc spans
          const $atc = $el.find(".addeventatc");
          const startDatetime =
            $atc.find("span.start").text().trim() || "";
          const endDatetime =
            $atc.find("span.end").text().trim() || undefined;
          const atcTitle = $atc.find("span.title").text().trim();
          const location =
            $atc.find("span.location").text().trim() || "";
          const timezone =
            $atc.find("span.timezone").text().trim() ||
            "America/Los_Angeles";

          // Fallback title from the event body link
          const $titleLink = $el.find(".EventItem-body h3 a");
          const title = atcTitle || $titleLink.text().trim();

          if (!title || !startDatetime) {
            logger.warn(
              { title, startDatetime },
              "Skipping event with missing title or start time"
            );
            return;
          }

          // Event URL (relative)
          const eventUrl =
            $titleLink.attr("href") || undefined;

          // Image URL (relative)
          const imageUrl =
            $el.find(".EventItem-image .SquareImage-image").attr("src") ||
            undefined;

          // Description HTML
          const descHtml =
            $el.find(".EventItem-description").html() || undefined;

          events.push({
            title,
            startDatetime,
            endDatetime,
            timezone,
            location,
            eventUrl,
            imageUrl,
            description: descHtml,
          });
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse KEXP event article");
        }
      });

      logger.info(
        { count: events.length, source: config.name },
        "Parsed KEXP events"
      );
      return events;
    },

    normalize(events: KexpRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        const parsed = parseKexpDatetime(e.startDatetime, e.timezone);
        if (!parsed) {
          logger.warn(
            { title: e.title, startDatetime: e.startDatetime },
            "Could not parse event datetime, skipping"
          );
          continue;
        }

        const artists = extractArtists(e.title);
        const slug = e.eventUrl
          ? extractSlug(e.eventUrl)
          : e.title
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-")
              .replace(/(^-|-$)/g, "");

        const description = e.description
          ? stripHtml(e.description)
          : undefined;

        const imageUrl = e.imageUrl
          ? e.imageUrl.startsWith("http")
            ? e.imageUrl
            : `${KEXP_BASE}${e.imageUrl}`
          : undefined;

        const eventUrl = e.eventUrl
          ? e.eventUrl.startsWith("http")
            ? e.eventUrl
            : `${KEXP_BASE}${e.eventUrl}`
          : undefined;

        normalized.push({
          sourceId: `kexp:${slug}`,
          sourceName: config.name,
          title: e.title,
          artists,
          venue: {
            name: e.location || config.defaultVenue,
            city: config.city,
            address: config.address,
          },
          eventDate: parsed.date,
          startTime: parsed.iso,
          eventUrl,
          description,
          imageUrl,
        });
      }

      return normalized;
    },
  };
}
