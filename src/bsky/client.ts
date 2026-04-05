/**
 * Bluesky AT Protocol client for posting event updates.
 *
 * Handles authentication, post creation with rich text (links, mentions),
 * and post tracking in the database.
 */
import { BskyAgent, RichText } from "@atproto/api";
import type { Database } from "../db/client";
import { bskyPosts } from "../db/schema";
import { createLogger } from "../utils/logger";

const logger = createLogger("bsky");

export interface BskyConfig {
  /** Bluesky handle (e.g. "seattleshows.bsky.social") */
  handle: string;
  /** App password (NOT the account password — generate at bsky.app/settings/app-passwords) */
  password: string;
  /** PDS service URL — defaults to public bsky */
  service?: string;
  /** Dry run mode — log posts but don't actually publish */
  dryRun?: boolean;
}

export interface PostResult {
  uri: string | null;
  cid: string | null;
  text: string;
  posted: boolean;
}

/**
 * Create a Bluesky client, authenticate, and return helpers for posting.
 */
export async function createBskyClient(config: BskyConfig) {
  const agent = new BskyAgent({
    service: config.service ?? "https://bsky.social",
  });

  if (!config.dryRun) {
    await agent.login({
      identifier: config.handle,
      password: config.password,
    });
    logger.info({ handle: config.handle }, "Logged in to Bluesky");
  } else {
    logger.info("Bluesky dry-run mode — posts will be logged but not published");
  }

  return {
    /**
     * Create a post with automatic rich text parsing (links, mentions, tags).
     * Returns the post URI and CID.
     */
    async post(text: string): Promise<PostResult> {
      const rt = new RichText({ text });
      await rt.detectFacets(agent);

      if (config.dryRun) {
        logger.info({ text, charCount: text.length }, "DRY RUN — would post");
        return { uri: null, cid: null, text, posted: false };
      }

      const response = await agent.post({
        text: rt.text,
        facets: rt.facets,
        createdAt: new Date().toISOString(),
      });

      logger.info(
        { uri: response.uri, charCount: text.length },
        "Posted to Bluesky"
      );

      return {
        uri: response.uri,
        cid: response.cid,
        text,
        posted: true,
      };
    },

    /**
     * Post and record it in the bsky_posts table for dedup tracking.
     */
    async postAndTrack(
      db: Database,
      text: string,
      postType: string,
      eventId?: number
    ): Promise<PostResult> {
      const result = await this.post(text);

      await db.insert(bskyPosts).values({
        postType,
        eventId: eventId ?? null,
        postUri: result.uri,
        postText: result.text,
      });

      return result;
    },
  };
}
