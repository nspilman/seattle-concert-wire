/**
 * Local dev server: starts the GraphQL API immediately, then optionally
 * refreshes data by scraping all keyless sources in the background.
 *
 * Usage:
 *   npx tsx src/serve-local.ts           # serve existing data (instant start)
 *   npx tsx src/serve-local.ts --scrape   # serve + scrape fresh data in background
 */
import "./utils/telemetry"; // Must be first — initializes OTel SDK
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb } from "./db/client";
import { createDefaultRegistry } from "./sources/registry";
import { runPipeline } from "./pipeline";
import { createGraphQLServer } from "./graphql/server";
import { createLogger } from "./utils/logger";

const logger = createLogger("serve-local");

async function main() {
  const { db } = createDb({ url: "file:local.db" });
  await migrate(db, { migrationsFolder: "./src/db/migrations" });

  // Start GraphQL server immediately so the UI is usable right away
  createGraphQLServer(db, 4000);

  // Optionally run pipeline in background
  const shouldScrape = process.argv.includes("--scrape");

  if (shouldScrape) {
    logger.info("Starting background pipeline scrape...");

    const registry = createDefaultRegistry({
      bandsintownAppId: "",
      bandsintownArtists: [],
    });

    const sources = registry.getNames();
    logger.info({ sourceCount: sources.length, sources }, "Pipeline sources");

    try {
      const result = await runPipeline(registry, db, { artifactsDir: "./artifacts" });
      logger.info(
        {
          runId: result.runId,
          durationMs: result.durationMs,
          totalEvents: result.totalEvents,
          created: result.totalCreated,
          updated: result.totalUpdated,
          linked: result.totalLinked,
          errors: result.totalErrors,
        },
        "Background pipeline complete"
      );
    } catch (err) {
      logger.error({ err }, "Background pipeline failed (server still running)");
    }
  } else {
    logger.info("Serving existing data. Use --scrape to refresh from sources.");
  }
}

main().catch((err) => {
  logger.fatal({ err }, "serve-local crashed");
  process.exit(1);
});
