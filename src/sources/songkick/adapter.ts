import axios from "axios";
import * as cheerio from "cheerio";
import type { SourceAdapter, FetchResult, NormalizedEvent, ScrapeFetchConfig } from "../types";
import type { SongkickRawEvent } from "./types";
import { createLogger } from "../../utils/logger";

const logger = createLogger("songkick");

const SONGKICK_METRO_URL =
  "https://www.songkick.com/metro-areas/2846-us-seattle";

export function createSongkickAdapter(): SourceAdapter<SongkickRawEvent> {
  const fetchConfig: ScrapeFetchConfig = {
    kind: "scrape",
    url: SONGKICK_METRO_URL,
    selectors: {
      ldJson: 'script[type="application/ld+json"]',
    },
  };

  return {
    name: "songkick",
    priority: 5,
    fetchConfig,

    async fetch(): Promise<FetchResult> {
      logger.info({ url: fetchConfig.url }, "Fetching Songkick metro page");
      const resp = await axios.get(fetchConfig.url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (compatible; VenueShowScraper/1.0)",
          Accept: "text/html",
        },
        timeout: 30_000,
      });
      return {
        kind: "html",
        body: resp.data as string,
        url: fetchConfig.url,
        fetchedAt: new Date(),
      };
    },

    parse(raw: FetchResult): SongkickRawEvent[] {
      if (raw.kind !== "html") {
        throw new Error(
          `Songkick adapter expects HTML FetchResult, got "${raw.kind}"`
        );
      }

      const $ = cheerio.load(raw.body);
      const events: SongkickRawEvent[] = [];

      $(fetchConfig.selectors.ldJson).each((_i, el) => {
        try {
          const text = $(el).html();
          if (!text) return;

          const parsed = JSON.parse(text);

          // LD+JSON can be a single object or an array
          const items = Array.isArray(parsed) ? parsed : [parsed];

          for (const item of items) {
            if (
              item["@type"] === "MusicEvent" ||
              item["@type"] === "Event"
            ) {
              // Validate minimum required fields
              if (item.name && item.startDate && item.location) {
                events.push(item as SongkickRawEvent);
              }
            }
          }
        } catch (err) {
          logger.warn({ error: err }, "Failed to parse LD+JSON block");
        }
      });

      logger.info({ count: events.length }, "Parsed Songkick events");
      return events;
    },

    normalize(events: SongkickRawEvent[]): NormalizedEvent[] {
      return events.map((e) => ({
        sourceId: `songkick:${e.url}`,
        sourceName: "songkick",
        title: e.name,
        artists: (e.performer ?? []).map((p) => p.name),
        venue: {
          name: e.location.name,
          city: e.location.address?.addressLocality ?? "Seattle",
          address: e.location.address?.streetAddress,
          latitude: e.location.geo?.latitude,
          longitude: e.location.geo?.longitude,
        },
        eventDate: e.startDate.split("T")[0],
        startTime: e.startDate.includes("T") ? e.startDate : undefined,
        eventUrl: e.url,
        description: e.description,
        imageUrl: e.image,
      }));
    },
  };
}
