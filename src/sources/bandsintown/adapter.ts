import axios from "axios";
import type {
  SourceAdapter,
  FetchResult,
  NormalizedEvent,
  ApiFetchConfig,
} from "../types";
import type { BandsintownRawEvent } from "./types";
import { createLogger } from "../../utils/logger";

const logger = createLogger("bandsintown");

const BANDSINTOWN_BASE_URL = "https://rest.bandsintown.com";

export interface BandsintownAdapterConfig {
  appId: string;
  /** Artists to track — Bandsintown requires per-artist queries */
  artists: string[];
}

export function createBandsintownAdapter(
  config: BandsintownAdapterConfig
): SourceAdapter<BandsintownRawEvent> {
  const fetchConfig: ApiFetchConfig = {
    kind: "api",
    baseUrl: BANDSINTOWN_BASE_URL,
    auth: {
      kind: "apiKey",
      key: config.appId,
      paramName: "app_id",
      in: "query",
    },
    rateLimit: { maxPerMinute: 60 },
  };

  return {
    name: "bandsintown",
    priority: 4,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info(
        { artistCount: config.artists.length },
        "Fetching Bandsintown events"
      );

      const allEvents: BandsintownRawEvent[] = [];

      for (const artist of config.artists) {
        try {
          const encodedArtist = encodeURIComponent(artist);
          const url = `${BANDSINTOWN_BASE_URL}/artists/${encodedArtist}/events`;
          const resp = await axios.get(url, {
            params: { app_id: config.appId, date: "upcoming" },
            timeout: 15_000,
          });

          if (Array.isArray(resp.data)) {
            allEvents.push(...resp.data);
          }

          logger.debug(
            { artist, count: resp.data?.length ?? 0 },
            "Fetched artist events"
          );
        } catch (err) {
          logger.warn({ artist, error: err }, "Failed to fetch artist events");
        }
      }

      return {
        kind: "json",
        data: allEvents,
        url: fetchConfig.baseUrl,
        fetchedAt: new Date(),
      };
    },

    parse(raw: FetchResult): BandsintownRawEvent[] {
      if (raw.kind !== "json") {
        throw new Error(
          `Bandsintown adapter expects JSON FetchResult, got "${raw.kind}"`
        );
      }

      const data = raw.data;
      if (!Array.isArray(data)) {
        logger.warn("Unexpected Bandsintown response format (not an array)");
        return [];
      }

      // Filter to events with minimum required fields
      const valid = (data as BandsintownRawEvent[]).filter(
        (e) => e.id && e.datetime && e.venue?.name
      );

      logger.info({ count: valid.length }, "Parsed Bandsintown events");
      return valid;
    },

    normalize(events: BandsintownRawEvent[]): NormalizedEvent[] {
      return events.map((e) => {
        const lat = parseFloat(e.venue.latitude);
        const lng = parseFloat(e.venue.longitude);

        return {
          sourceId: `bandsintown:${e.id}`,
          sourceName: "bandsintown",
          title: e.title || `${e.artist?.name ?? "Unknown"} at ${e.venue.name}`,
          artists: e.lineup?.length
            ? e.lineup
            : e.artist?.name
              ? [e.artist.name]
              : [],
          venue: {
            name: e.venue.name,
            city: e.venue.city,
            address: e.venue.street_address,
            latitude: isNaN(lat) ? undefined : lat,
            longitude: isNaN(lng) ? undefined : lng,
          },
          eventDate: e.datetime.split("T")[0],
          startTime: e.datetime,
          eventUrl:
            e.url ?? e.offers?.find((o) => o.status === "available")?.url,
          description: e.description,
          imageUrl: e.artist?.image_url ?? e.artist?.thumb_url,
        };
      });
    },
  };
}
