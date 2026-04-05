#!/usr/bin/env npx tsx
/**
 * Post event updates to Bluesky.
 *
 * Usage:
 *   npx tsx src/run-post.ts              # dry-run (preview posts)
 *   npx tsx src/run-post.ts --live       # actually post to Bluesky
 *   npx tsx src/run-post.ts --type new   # only new show announcements
 *   npx tsx src/run-post.ts --type today # only today's digest
 *   npx tsx src/run-post.ts --type cancel # only cancellations
 *
 * Environment:
 *   BSKY_HANDLE   — Bluesky handle (e.g. seattleshows.bsky.social)
 *   BSKY_PASSWORD  — App password from bsky.app/settings/app-passwords
 */
import "dotenv/config";
import { createDb } from "./db/client";
import { computeDiff } from "./bsky/diff";
import { generatePosts } from "./bsky/formatter";
import { createBskyClient } from "./bsky/client";
import { createLogger } from "./utils/logger";

const logger = createLogger("run-post");

async function main() {
  const args = process.argv.slice(2);
  const isLive = args.includes("--live");
  const typeFilter = args.find((a) => a === "--type")
    ? args[args.indexOf("--type") + 1]
    : null;

  const { db } = createDb({
    url: process.env.TURSO_DATABASE_URL ?? "file:local.db",
    authToken: process.env.TURSO_AUTH_TOKEN,
  });

  // 1. Compute diff
  logger.info("Computing event diff…");
  const diff = await computeDiff(db);

  // 2. Generate posts
  let posts = generatePosts(diff);

  // Filter by type if requested
  if (typeFilter) {
    const typeMap: Record<string, string> = {
      new: "new_show",
      today: "todays_shows",
      cancel: "cancellation",
    };
    const mapped = typeMap[typeFilter];
    if (mapped) {
      posts = posts.filter((p) => p.postType === mapped);
    }
  }

  if (posts.length === 0) {
    logger.info("No posts to publish");
    return;
  }

  logger.info({ postCount: posts.length, types: [...new Set(posts.map((p) => p.postType))] }, "Posts generated");

  // 3. Preview
  for (const post of posts) {
    console.log(`\n── ${post.postType}${post.eventId ? ` (event #${post.eventId})` : ""} ──`);
    console.log(post.text);
    console.log(`[${post.text.length} chars]`);
  }

  // 4. Post to Bluesky
  if (!isLive) {
    console.log("\n🔒 DRY RUN — add --live to actually post to Bluesky");
    return;
  }

  const handle = process.env.BSKY_HANDLE;
  const password = process.env.BSKY_PASSWORD;

  if (!handle || !password) {
    logger.error("Missing BSKY_HANDLE or BSKY_PASSWORD environment variables");
    process.exit(1);
  }

  const client = await createBskyClient({
    handle,
    password,
    dryRun: false,
  });

  let posted = 0;
  for (const post of posts) {
    try {
      const result = await client.postAndTrack(db, post.text, post.postType, post.eventId);
      if (result.posted) posted++;

      // Rate limit: 2 seconds between posts
      await new Promise((r) => setTimeout(r, 2000));
    } catch (err) {
      logger.error({ err, postType: post.postType }, "Failed to post");
    }
  }

  logger.info({ posted, total: posts.length }, "Posting complete");
}

main().catch((err) => {
  logger.fatal({ err }, "run-post crashed");
  process.exit(1);
});
