/**
 * Live pipeline run: all scrape-based sources against a local SQLite DB.
 *
 * Usage: npx tsx src/run-live.ts [--source <name>]
 */
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb } from "./db/client";
import { createDefaultRegistry } from "./sources/registry";
import { runPipeline } from "./pipeline";
import { createLogger } from "./utils/logger";

const logger = createLogger("run-live");

async function main() {
  // Use file-based DB so data persists across runs
  const dbUrl = process.env.DATABASE_URL ?? "file:local.db";
  const { db, close } = createDb({ url: dbUrl });
  await migrate(db, { migrationsFolder: "./src/db/migrations" });

  // Build full registry (API sources will be skipped without keys)
  const registry = createDefaultRegistry({
    bandsintownAppId: process.env.BANDSINTOWN_APP_ID ?? "",
    bandsintownArtists: [],
    ticketmasterApiKey: process.env.TICKETMASTER_API_KEY,
  });

  // Optional: filter to a single source via CLI arg
  const sourceArg = process.argv.find((a, i) => process.argv[i - 1] === "--source");

  logger.info(
    {
      source: sourceArg ?? "all",
      availableSources: registry.getNames(),
      dbUrl,
    },
    "Starting live pipeline"
  );

  const result = await runPipeline(registry, db, {
    artifactsDir: "./artifacts",
    source: sourceArg,
  });

  logger.info(
    {
      runId: result.runId,
      durationMs: result.durationMs,
      totalEvents: result.totalEvents,
      created: result.totalCreated,
      updated: result.totalUpdated,
      linked: result.totalLinked,
      skipped: result.totalSkipped,
      errors: result.totalErrors,
      artifactsDir: result.runDir,
    },
    "Pipeline complete"
  );

  for (const sr of result.sourceResults) {
    logger.info(
      {
        source: sr.source,
        eventCount: sr.eventCount,
        durationMs: sr.durationMs,
        created: sr.storeResult.created,
        updated: sr.storeResult.updated,
        linked: sr.storeResult.linked,
        skipped: sr.storeResult.skipped,
        ...(sr.error ? { error: sr.error } : {}),
      },
      sr.error ? "Source FAILED" : "Source result"
    );
  }

  close();
}

main().catch((err) => {
  logger.fatal({ err }, "run-live crashed");
  process.exit(1);
});
