/**
 * Step-by-step pipeline demo using fixture data.
 * Captures output at each stage for presentation artifacts.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb } from "./db/client";
import { events, venues, artists, eventArtists, eventSources, sources } from "./db/schema";
import { createSongkickAdapter } from "./sources/songkick/adapter";
import { createBandsintownAdapter } from "./sources/bandsintown/adapter";
import { storeEvents } from "./steps/store";
import type { FetchResult } from "./sources/types";

function header(step: string) {
  console.log(`\n${"=".repeat(70)}`);
  console.log(`  ${step}`);
  console.log(`${"=".repeat(70)}\n`);
}

function subheader(label: string) {
  console.log(`\n--- ${label} ---\n`);
}

async function main() {
  // ════════════════════════════════════════════════════════════════
  // STEP 1: FETCH — Raw data from sources
  // ════════════════════════════════════════════════════════════════
  header("STEP 1: FETCH — Raw data from sources");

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

  subheader("Songkick FetchResult (HTML, first 400 chars)");
  const songkickFetchResult: FetchResult = {
    kind: "html",
    body: songkickHtml,
    url: "https://www.songkick.com/metro-areas/2846-us-seattle",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
  console.log(`kind: "${songkickFetchResult.kind}"`);
  console.log(`url:  "${songkickFetchResult.url}"`);
  console.log(`body: "${songkickFetchResult.body.substring(0, 400)}..."`);
  console.log(`\n(${songkickFetchResult.body.length} chars total)`);

  subheader("Bandsintown FetchResult (JSON, event count)");
  const bandsintownFetchResult: FetchResult = {
    kind: "json",
    data: bandsintownJson,
    url: "https://rest.bandsintown.com/artists/Fleet%20Foxes/events",
    fetchedAt: new Date("2026-03-22T12:00:00Z"),
  };
  console.log(`kind: "${bandsintownFetchResult.kind}"`);
  console.log(`url:  "${bandsintownFetchResult.url}"`);
  console.log(`data: Array of ${(bandsintownFetchResult.data as any[]).length} events`);
  console.log(`\nFirst event (raw JSON):`);
  console.log(JSON.stringify(bandsintownJson[0], null, 2));

  // ════════════════════════════════════════════════════════════════
  // STEP 2: PARSE — Extract source-specific event objects
  // ════════════════════════════════════════════════════════════════
  header("STEP 2: PARSE — Extract source-specific event objects");

  const songkickAdapter = createSongkickAdapter();
  const bandsintownAdapter = createBandsintownAdapter({
    appId: "demo",
    artists: ["Fleet Foxes"],
  });

  const songkickRawEvents = songkickAdapter.parse(songkickFetchResult);
  const bandsintownRawEvents = bandsintownAdapter.parse(bandsintownFetchResult);

  subheader(`Songkick: parsed ${songkickRawEvents.length} MusicEvent objects from LD+JSON`);
  for (const e of songkickRawEvents) {
    console.log(`  [${e["@type"]}] "${e.name}"`);
    console.log(`    startDate: ${e.startDate}`);
    console.log(`    venue:     ${e.location.name}`);
    console.log(`    performers: ${e.performer.map((p) => p.name).join(", ") || "(none)"}`);
    console.log(`    url:       ${e.url}`);
    console.log();
  }

  subheader(`Bandsintown: parsed ${bandsintownRawEvents.length} events from JSON API`);
  for (const e of bandsintownRawEvents) {
    console.log(`  [id: ${e.id}] "${e.title || `${e.artist?.name} at ${e.venue.name}`}"`);
    console.log(`    datetime: ${e.datetime}`);
    console.log(`    venue:    ${e.venue.name} (${e.venue.city})`);
    console.log(`    lineup:   ${e.lineup?.join(", ") || e.artist?.name || "(none)"}`);
    console.log(`    offers:   ${e.offers?.length || 0}`);
    console.log();
  }

  // ════════════════════════════════════════════════════════════════
  // STEP 3: NORMALIZE — Map to universal NormalizedEvent schema
  // ════════════════════════════════════════════════════════════════
  header("STEP 3: NORMALIZE — Map to universal NormalizedEvent schema");

  const songkickNormalized = songkickAdapter.normalize(songkickRawEvents);
  const bandsintownNormalized = bandsintownAdapter.normalize(bandsintownRawEvents);

  subheader(`Songkick → ${songkickNormalized.length} NormalizedEvents`);
  for (const ne of songkickNormalized) {
    console.log(JSON.stringify(ne, null, 2));
    console.log();
  }

  subheader(`Bandsintown → ${bandsintownNormalized.length} NormalizedEvents`);
  for (const ne of bandsintownNormalized) {
    console.log(JSON.stringify(ne, null, 2));
    console.log();
  }

  // ════════════════════════════════════════════════════════════════
  // STEP 4: STORE — Dedupe + upsert into SQLite
  // ════════════════════════════════════════════════════════════════
  header("STEP 4: STORE — Dedupe + upsert into SQLite (in-memory)");

  const { db, close } = createDb({ url: ":memory:" });
  await migrate(db, { migrationsFolder: "./src/db/migrations" });

  subheader("Pass 1: Store Songkick events (priority 5)");
  const songkickResult = await storeEvents(db, songkickNormalized, 5);
  console.log(`Result: ${JSON.stringify(songkickResult)}`);

  subheader("Pass 2: Store Bandsintown events (priority 4)");
  const bandsintownResult = await storeEvents(db, bandsintownNormalized, 4);
  console.log(`Result: ${JSON.stringify(bandsintownResult)}`);

  subheader("Pass 3: Re-run Songkick (idempotency check)");
  const rerunResult = await storeEvents(db, songkickNormalized, 5);
  console.log(`Result: ${JSON.stringify(rerunResult)}`);

  // ════════════════════════════════════════════════════════════════
  // DB STATE — Final database contents
  // ════════════════════════════════════════════════════════════════
  header("FINAL DB STATE");

  subheader("Sources");
  const allSources = await db.select().from(sources);
  console.table(allSources.map((s) => ({ id: s.id, name: s.name, priority: s.priority })));

  subheader("Venues");
  const allVenues = await db.select().from(venues);
  console.table(allVenues.map((v) => ({ id: v.id, name: v.name, slug: v.slug, city: v.city })));

  subheader("Artists");
  const allArtists = await db.select().from(artists);
  console.table(allArtists.map((a) => ({ id: a.id, name: a.name, slug: a.slug })));

  subheader("Events");
  const allEvents = await db.select().from(events);
  console.table(
    allEvents.map((e) => ({
      id: e.id,
      title: e.title,
      venueId: e.venueId,
      eventDate: e.eventDate,
      startTime: e.startTime,
    }))
  );

  subheader("Event↔Artist Links");
  const allEA = await db.select().from(eventArtists);
  console.table(allEA);

  subheader("Event↔Source Provenance");
  const allES = await db.select().from(eventSources);
  console.table(
    allES.map((es) => ({
      eventId: es.eventId,
      sourceId: es.sourceId,
      sourceEventId: es.sourceEventId,
      scrapedAt: es.scrapedAt,
    }))
  );

  close();
}

main().catch(console.error);
