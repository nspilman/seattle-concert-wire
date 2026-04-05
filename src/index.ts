import "./utils/telemetry"; // Must be first — initializes OTel SDK
import { Command } from "commander";
import { loadConfig } from "./utils/config";
import { createLogger } from "./utils/logger";
import { createDb } from "./db/client";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDefaultRegistry } from "./sources/registry";
import { runPipeline } from "./pipeline";
import { createGraphQLServer } from "./graphql/server";

const logger = createLogger("cli");

const program = new Command();

program
  .name("bsky-venue-show-scraper")
  .description("Scrape venue events and normalize into a unified database")
  .version("1.0.0");

program
  .command("run")
  .description("Run the scraping pipeline")
  .option("-s, --source <name>", "Run only a specific source adapter")
  .option(
    "-f, --from-phase <phase>",
    "Resume from this phase using cached artifacts (fetch|parse|normalize|artist-match|venue-match|store)"
  )
  .action(async (options: { source?: string; fromPhase?: string }) => {
    const config = loadConfig();

    const { db, close } = createDb({
      url: config.turso.databaseUrl,
      authToken: config.turso.authToken,
    });

    // Auto-run migrations
    await migrate(db, { migrationsFolder: "./src/db/migrations" });

    const registry = createDefaultRegistry({
      bandsintownAppId: config.bandsintown.appId,
      bandsintownArtists: [], // TODO: configure artist list
    });

    const validPhases = ["fetch", "parse", "normalize", "artist-match", "venue-match", "store"];
    if (options.fromPhase && !validPhases.includes(options.fromPhase)) {
      logger.error(
        { phase: options.fromPhase, validPhases },
        "Invalid phase"
      );
      process.exit(1);
    }

    logger.info(
      {
        source: options.source ?? "all",
        fromPhase: options.fromPhase ?? "fetch",
        availableSources: registry.getNames(),
      },
      "Starting pipeline"
    );

    const result = await runPipeline(registry, db, {
      source: options.source,
      fromPhase: options.fromPhase as any,
    });

    // Structured summary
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
        sr.error ? "Source failed" : "Source result"
      );
    }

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
      "Pipeline summary"
    );

    close();
  });

program
  .command("serve")
  .description("Start the GraphQL API server")
  .option("-p, --port <number>", "Port to listen on", "4000")
  .action(async (options: { port: string }) => {
    const config = loadConfig();

    const { db } = createDb({
      url: config.turso.databaseUrl,
      authToken: config.turso.authToken,
    });

    // Auto-run migrations
    await migrate(db, { migrationsFolder: "./src/db/migrations" });

    createGraphQLServer(db, parseInt(options.port, 10));
  });

program.parse();
