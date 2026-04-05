/**
 * Google Calendar adapter — fetches events from a public Google Calendar.
 *
 * Configurable for multiple venues. Each venue has its own calendar ID
 * and API key. Designed for venues that embed a public Google Calendar
 * on their website (e.g., Blue Moon Tavern via Wix).
 */
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type {
  GoogleCalendarRawEvent,
  GoogleCalendarApiResponse,
} from "./types";
import { fetchJson } from "../fetch-helpers";
import { createLogger } from "../../utils/logger";

const logger = createLogger("google-calendar");

const GCAL_BASE_URL =
  "https://clients6.google.com/calendar/v3/calendars";

/** Configuration for a single Google Calendar venue */
export interface GoogleCalendarVenueConfig {
  /** Adapter name, e.g. "gcal-blue-moon-tavern" */
  name: string;
  /** Google Calendar ID */
  calendarId: string;
  /** Public API key (embedded in the venue's site) */
  apiKey: string;
  /** Fallback venue name */
  defaultVenue: string;
  /** Venue street address */
  address?: string;
  /** Default city */
  city: string;
  /** Priority for cross-source dedup */
  priority: number;
  /** Patterns to exclude non-music events (e.g., karaoke, open mic) */
  excludePatterns: RegExp[];
}

/** Pre-configured Seattle Google Calendar venues */
export const SEATTLE_GOOGLE_CALENDAR_VENUES: GoogleCalendarVenueConfig[] = [
  {
    name: "gcal-blue-moon-tavern",
    calendarId: "k3bcrptn7frodqrcbe093i3s4o@group.calendar.google.com",
    apiKey: "AIzaSyDOtGM5jr8bNp1utVpG2_gSRH03RNGBkI8",
    defaultVenue: "Blue Moon Tavern",
    address: "712 NE 45th St, Seattle, WA 98105",
    city: "Seattle",
    priority: 8,
    excludePatterns: [
      /karaoke/i,
      /open\s+mic/i,
      /art\s*[&+]\s*crafts/i,
      /bingo/i,
    ],
  },
];

/**
 * Check whether an event summary matches any exclude pattern.
 */
export function shouldExclude(
  summary: string,
  patterns: RegExp[]
): boolean {
  return patterns.some((re) => re.test(summary));
}

/**
 * Extract artist names from a Google Calendar event summary.
 *
 * Splits on `, ` and ` w/ ` / ` with ` (case-insensitive).
 * Does NOT split on `&` since it commonly appears in band names
 * (e.g., "Hound & The Fury").
 */
export function extractArtists(summary: string): string[] {
  return summary
    .split(/,\s+|\s+w\/\s+|\s+with\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Strip HTML tags from a description string.
 * Returns undefined if the result is empty.
 */
export function stripHtml(html: string | undefined): string | undefined {
  if (!html) return undefined;
  const text = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();
  return text || undefined;
}

export function createGoogleCalendarAdapter(
  config: GoogleCalendarVenueConfig
): SourceAdapter<GoogleCalendarRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: GCAL_BASE_URL,
    auth: {
      kind: "apiKey",
      key: config.apiKey,
      paramName: "key",
      in: "query",
    },
  };

  return {
    name: config.name,
    priority: config.priority,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { venue: config.name, calendarId: config.calendarId },
        "Fetching Google Calendar events"
      );

      const now = new Date();
      const future = new Date();
      future.setDate(future.getDate() + 90);

      const url = `${GCAL_BASE_URL}/${encodeURIComponent(config.calendarId)}/events`;

      const result = await fetchJson({
        url,
        params: {
          key: config.apiKey,
          timeMin: now.toISOString(),
          timeMax: future.toISOString(),
          singleEvents: "true",
          maxResults: 250,
          orderBy: "startTime",
        },
      });

      if (result.kind === "json") {
        const response = result.data as GoogleCalendarApiResponse;
        if (response.nextPageToken) {
          logger.warn(
            {
              venue: config.name,
              nextPageToken: response.nextPageToken,
              itemCount: response.items?.length,
            },
            "Google Calendar response has nextPageToken — results may be truncated"
          );
        }

        logger.info(
          {
            venue: config.name,
            totalEvents: response.items?.length ?? 0,
          },
          "Finished fetching Google Calendar events"
        );
      }

      return result;
    },

    parse(raw: FetchResult): GoogleCalendarRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Google Calendar adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const response = raw.data as GoogleCalendarApiResponse;
      if (!response?.items || !Array.isArray(response.items)) {
        logger.warn(
          "Unexpected Google Calendar response format (missing items array)"
        );
        return [];
      }

      // Filter out cancelled events and events without a summary
      const valid = response.items.filter(
        (e) => e.status !== "cancelled" && e.summary
      );

      logger.info(
        { total: response.items.length, valid: valid.length },
        "Parsed Google Calendar events"
      );
      return valid;
    },

    normalize(events: GoogleCalendarRawEvent[]): NormalizedEvent[] {
      const normalized: NormalizedEvent[] = [];

      for (const e of events) {
        // Skip non-music events based on exclude patterns
        if (shouldExclude(e.summary!, config.excludePatterns)) {
          logger.debug(
            { summary: e.summary },
            "Excluding non-music event"
          );
          continue;
        }

        const artists = extractArtists(e.summary!);

        // Handle timed vs all-day events
        let eventDate: string;
        let startTime: string | undefined;

        if (e.start.dateTime) {
          // Timed event — dateTime includes timezone offset, extract date portion
          eventDate = e.start.dateTime.split("T")[0];
          startTime = e.start.dateTime;
        } else if (e.start.date) {
          // All-day event
          eventDate = e.start.date;
          startTime = undefined;
        } else {
          logger.warn(
            { id: e.id, summary: e.summary },
            "Event has no start date, skipping"
          );
          continue;
        }

        normalized.push({
          sourceId: `gcal:${e.id}`,
          sourceName: config.name,
          title: e.summary!,
          artists,
          venue: {
            name: config.defaultVenue,
            city: config.city,
            address: config.address,
          },
          eventDate,
          startTime,
          eventUrl: e.htmlLink,
          description: stripHtml(e.description),
        });
      }

      return normalized;
    },
  };
}
