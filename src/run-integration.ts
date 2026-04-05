/**
 * Integration test: runs the full pipeline with fixture-backed adapters
 * through runPipeline(), saving real artifacts to disk.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb } from "./db/client";
import { createSongkickAdapter } from "./sources/songkick/adapter";
import { createBandsintownAdapter } from "./sources/bandsintown/adapter";
import { SourceRegistry } from "./sources/types";
import { runPipeline } from "./pipeline";
import { createLogger } from "./utils/logger";
import type { FetchResult, SourceAdapter } from "./sources/types";

const logger = createLogger("integration");

// Read fixture data
const songkickHtml = readFileSync(
  join(__dirname, "sources/songkick/__tests__/fixtures/sample.html"),
  "utf-8"
);
const bandsintownJson = JSON.parse(
  readFileSync(
    join(__dirname, "sources/bandsintown/__tests__/fixtures/sample.json"),
    "utf-8"
  )
);

// Create adapters that use fixture data for fetch() but real parse()/normalize()
function fixtureBackedSongkick(): SourceAdapter<any> {
  const real = createSongkickAdapter();
  return {
    ...real,
    async fetch(): Promise<FetchResult> {
      return {
        kind: "html",
        body: songkickHtml,
        url: "https://www.songkick.com/metro-areas/2846-us-seattle",
        fetchedAt: new Date(),
      };
    },
  };
}

function fixtureBackedBandsintown(): SourceAdapter<any> {
  const real = createBandsintownAdapter({ appId: "demo", artists: ["Fleet Foxes"] });
  return {
    ...real,
    async fetch(): Promise<FetchResult> {
      return {
        kind: "json",
        data: bandsintownJson,
        url: "https://rest.bandsintown.com/artists/Fleet%20Foxes/events",
        fetchedAt: new Date(),
      };
    },
  };
}

async function main() {
  const { db, close } = createDb({ url: ":memory:" });
  await migrate(db, { migrationsFolder: "./src/db/migrations" });

  const registry = new SourceRegistry();
  registry.register(fixtureBackedSongkick());
  registry.register(fixtureBackedBandsintown());

  const result = await runPipeline(registry, db, {
    artifactsDir: "./artifacts",
  });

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
    "Integration pipeline complete"
  );

  close();
}

main().catch((err) => {
  logger.fatal({ err }, "integration run crashed");
  process.exit(1);
});
