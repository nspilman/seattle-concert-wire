/**
 * VenuePilot adapter — configurable adapter for any venue using VenuePilot.
 *
 * Fetches events from the VenuePilot GraphQL API:
 *   POST https://www.venuepilot.co/graphql
 *   { query: "...", variables: { accountIds: [...], startDate: "..." } }
 *
 * Used by: Conor Byrne, Baba Yaga, and any future VenuePilot venues.
 */
import axios from "axios";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { VenuePilotRawEvent, VenuePilotConfig } from "./types";
import { createLogger, elapsed } from "../../utils/logger";
import { withSpan, fetchDuration, fetchResponseSize, fetchErrors } from "../../utils/telemetry";

const GRAPHQL_URL = "https://www.venuepilot.co/graphql";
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

/** All Seattle VenuePilot venues */
export const SEATTLE_VENUEPILOT_VENUES: VenuePilotConfig[] = [
  {
    name: "conor-byrne",
    accountId: 194,
    venueName: "Conor Byrne Cooperative",
    city: "Seattle",
    origin: "https://www.conorbyrnepub.com",
  },
  {
    name: "baba-yaga",
    accountId: 2906,
    venueName: "Baba Yaga",
    city: "Seattle",
    origin: "https://babayagaseattle.com",
  },
];

/**
 * Parse artists from a VenuePilot event.
 *
 * Prefers announceArtists (richer data), then artists, then title parsing.
 */
export function extractArtists(event: VenuePilotRawEvent): string[] {
  if (event.announceArtists.length > 0) {
    return event.announceArtists.map((a) => a.name).filter(Boolean);
  }

  if (event.artists.length > 0) {
    return event.artists.map((a) => a.name).filter(Boolean);
  }

  return parseArtistsFromTitle(event.name);
}

/**
 * Parse artists from event title when structured data is unavailable.
 */
export function parseArtistsFromTitle(title: string): string[] {
  let cleaned = title
    .replace(/^(SOLD OUT!?\s*)/i, "")
    .replace(/^[^:]+Pres[e]?nts?:\s*/i, "")
    .replace(/\s*\((?!of\b)[^)]*\)\s*/gi, " ")
    .trim();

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

function toIsoDatetime(date: string, time: string | null): string | undefined {
  if (!time) return undefined;
  return `${date}T${time}`;
}

export function createVenuePilotAdapter(config: VenuePilotConfig): SourceAdapter<VenuePilotRawEvent> {
  const log = createLogger(config.name);

  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: GRAPHQL_URL,
    auth: { kind: "none" },
  };

  return {
    name: config.name,
    priority: PRIORITY,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      return withSpan("http.fetch", { "http.url": GRAPHQL_URL, "http.content_type": "json" }, async (span) => {
        const t = performance.now();
        const startDate = new Date().toISOString().slice(0, 10);

        log.info({ url: GRAPHQL_URL, accountId: config.accountId }, `Fetching ${config.venueName} events via VenuePilot GraphQL`);

        try {
          const resp = await axios.post(
            GRAPHQL_URL,
            {
              query: EVENTS_QUERY,
              variables: {
                accountIds: [config.accountId],
                startDate,
                limit: 100,
              },
            },
            {
              headers: {
                "Content-Type": "application/json",
                "User-Agent": "Mozilla/5.0 (compatible; VenueShowScraper/1.0)",
                Origin: config.origin,
                Referer: `${config.origin}/`,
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

          log.info(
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

    parse(raw: FetchResult): VenuePilotRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(`${config.name} adapter expects JSON FetchResult, got "${raw.kind}"`);
      }

      const data = raw.data as { data?: { publicEvents?: VenuePilotRawEvent[] }; errors?: unknown[] };

      if (data.errors) {
        log.error({ errors: data.errors }, "VenuePilot GraphQL returned errors");
      }

      const events = data.data?.publicEvents ?? [];

      log.info({ count: events.length }, `Parsed ${config.venueName} events`);
      return events;
    },

    normalize(events: VenuePilotRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        if (!e.date) {
          log.warn({ id: e.id, name: e.name }, "Event missing date, skipping");
          continue;
        }

        const artists = extractArtists(e);
        const imageUrl = e.announceImages?.[0]?.versions?.cover?.src ?? undefined;
        const description = e.description
          ? e.description.replace(/<[^>]*>/g, "").trim() || undefined
          : undefined;

        normalized.push({
          sourceId: `${config.name}:${e.id}`,
          sourceName: config.name,
          title: e.name,
          artists,
          venue: {
            name: e.venue?.name ?? config.venueName,
            city: config.city,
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
