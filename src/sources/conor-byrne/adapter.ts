/**
 * Conor Byrne adapter — fetches events from VenuePilot GraphQL API.
 *
 * The Conor Byrne Cooperative website uses a VenuePilot widget that
 * loads events via GraphQL. We call the same API directly:
 *   POST https://www.venuepilot.co/graphql
 *   { query: "...", variables: { accountIds: [194], startDate: "..." } }
 *
 * This is a JSON/API-based adapter (no HTML scraping needed).
 */
import axios from "axios";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { ConorByrneRawEvent } from "./types";
import { createLogger, elapsed } from "../../utils/logger";
import { withSpan, fetchDuration, fetchResponseSize, fetchErrors } from "../../utils/telemetry";

const logger = createLogger("conor-byrne");

const GRAPHQL_URL = "https://www.venuepilot.co/graphql";
const ACCOUNT_ID = 194;
const VENUE_NAME = "Conor Byrne Cooperative";
const CITY = "Seattle";
const PRIORITY = 7; // venue-direct

const EVENTS_QUERY = `
  query (
    $accountIds: [Int!]!
    $startDate: String!
    $endDate: String
    $limit: Int
  ) {
    publicEvents(
      accountIds: $accountIds
      startDate: $startDate
      endDate: $endDate
      limit: $limit
    ) {
      id
      name
      date
      doorTime
      startTime
      endTime
      minimumAge
      description
      status
      ticketsUrl
      venue { name }
      artists { id name }
      announceArtists { name spotify instagram }
      announceImages { name versions { cover { src } } }
    }
  }
`;

/**
 * Parse artists from a Conor Byrne event.
 *
 * VenuePilot provides structured artist data in both `artists` and
 * `announceArtists` fields. We prefer `announceArtists` (more complete),
 * falling back to `artists`, then parsing the event title.
 */
export function extractArtists(event: ConorByrneRawEvent): string[] {
  // Prefer announceArtists (richer data)
  if (event.announceArtists.length > 0) {
    return event.announceArtists.map((a) => a.name).filter(Boolean);
  }

  // Fall back to artists
  if (event.artists.length > 0) {
    return event.artists.map((a) => a.name).filter(Boolean);
  }

  // Last resort: parse the title
  return parseArtistsFromTitle(event.name);
}

/**
 * Parse artists from event title when structured data is unavailable.
 * Handles patterns like:
 *   "Band A w/ Band B & Band C"
 *   "SOLD OUT! Band A, Band B"
 */
export function parseArtistsFromTitle(title: string): string[] {
  let cleaned = title
    .replace(/^(SOLD OUT!?\s*)/i, "")
    .replace(/^[^:]+Pres[e]?nts?:\s*/i, "")
    .replace(/\s*\((?!of\b)[^)]*\)\s*/gi, " ")
    .trim();

  // Don't try to parse non-artist event titles
  if (/open mic|song share|trivia|karaoke|dance lesson/i.test(cleaned)) {
    return [];
  }

  const parts = cleaned.split(/\s+w\/\s+|\s+with\s+/i);
  const artists: string[] = [];

  for (const part of parts) {
    const subParts = part
      .split(/,\s+|\s+&\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    artists.push(...subParts);
  }

  return artists;
}

/**
 * Convert VenuePilot time string "HH:MM:SS" to ISO datetime.
 */
function toIsoDatetime(date: string, time: string | null): string | undefined {
  if (!time) return undefined;
  // time is "HH:MM:SS", date is "YYYY-MM-DD"
  return `${date}T${time}`;
}

export function createConorByrneAdapter(): SourceAdapter<ConorByrneRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: GRAPHQL_URL,
    auth: { kind: "none" },
  };

  return {
    name: "conor-byrne",
    priority: PRIORITY,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      return withSpan("http.fetch", { "http.url": GRAPHQL_URL, "http.content_type": "json" }, async (span) => {
        const t = performance.now();
        const startDate = new Date().toISOString().slice(0, 10);

        logger.info({ url: GRAPHQL_URL, accountId: ACCOUNT_ID }, "Fetching Conor Byrne events via VenuePilot GraphQL");

        try {
          const resp = await axios.post(
            GRAPHQL_URL,
            {
              query: EVENTS_QUERY,
              variables: {
                accountIds: [ACCOUNT_ID],
                startDate,
                limit: 100,
              },
            },
            {
              headers: {
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (compatible; VenueShowScraper/1.0)",
                Origin: "https://www.conorbyrnepub.com",
                Referer: "https://www.conorbyrnepub.com/",
              },
              timeout: 30_000,
            }
          );

          const size = JSON.stringify(resp.data).length;
          const duration = elapsed(t);

          span.setAttribute("http.status_code", resp.status);
          span.setAttribute("http.response_bytes", size);

          fetchDuration.record(duration, { url_host: "venuepilot.co", content_type: "json" });
          fetchResponseSize.record(size, { url_host: "venuepilot.co" });

          logger.info(
            { status: resp.status, bytes: size, durationMs: duration },
            "VenuePilot GraphQL fetch complete"
          );

          return {
            kind: "json" as const,
            data: resp.data,
            url: GRAPHQL_URL,
            fetchedAt: new Date(),
          };
        } catch (err) {
          fetchErrors.add(1, { url_host: "venuepilot.co", content_type: "json" });
          throw err;
        }
      });
    },

    parse(raw: FetchResult): ConorByrneRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(`Conor Byrne adapter expects JSON FetchResult, got "${raw.kind}"`);
      }

      const data = raw.data as { data?: { publicEvents?: ConorByrneRawEvent[] }; errors?: unknown[] };

      if (data.errors) {
        logger.error({ errors: data.errors }, "VenuePilot GraphQL returned errors");
      }

      const events = data.data?.publicEvents ?? [];

      logger.info({ count: events.length }, "Parsed Conor Byrne events");
      return events;
    },

    normalize(events: ConorByrneRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        if (!e.date) {
          logger.warn({ id: e.id, name: e.name }, "Event missing date, skipping");
          continue;
        }

        const artists = extractArtists(e);

        // Get cover image
        const imageUrl = e.announceImages?.[0]?.versions?.cover?.src ?? undefined;

        // Strip HTML from description
        const description = e.description
          ? e.description.replace(/<[^>]*>/g, "").trim() || undefined
          : undefined;

        normalized.push({
          sourceId: `conor-byrne:${e.id}`,
          sourceName: "conor-byrne",
          title: e.name,
          artists,
          venue: {
            name: e.venue?.name ?? VENUE_NAME,
            city: CITY,
          },
          eventDate: e.date,
          startTime: toIsoDatetime(e.date, e.startTime),
          eventUrl: e.ticketsUrl ?? undefined,
          description,
          imageUrl,
        });
      }

      return normalized;
    },
  };
}
