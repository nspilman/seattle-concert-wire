import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { migrate } from "drizzle-orm/libsql/migrator";
import { createDb, type Database, type DbConnection } from "../db/client";
import { events, eventSources } from "../db/schema";
import { SourceRegistry, type SourceAdapter, type FetchResult, type NormalizedEvent } from "../sources/types";
import { runPipeline } from "../pipeline";

let conn: DbConnection;
let db: Database;
let tmpArtifactsDir: string;

beforeEach(async () => {
  conn = createDb({ url: ":memory:" });
  db = conn.db;
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
  tmpArtifactsDir = mkdtempSync(join(tmpdir(), "pipeline-test-"));
});

afterEach(() => {
  conn.close();
  rmSync(tmpArtifactsDir, { recursive: true, force: true });
});

/** Create a mock adapter that threads data through fetch→parse→normalize */
function createMockAdapter(
  name: string,
  priority: number,
  mockEvents: NormalizedEvent[]
): SourceAdapter<NormalizedEvent> {
  return {
    name,
    priority,
    fetchConfig: { kind: "api", baseUrl: "https://mock.test", auth: { kind: "none" } },

    async fetch(): Promise<FetchResult> {
      return { kind: "json", data: mockEvents, url: "https://mock.test", fetchedAt: new Date() };
    },

    parse(raw: FetchResult): NormalizedEvent[] {
      // Actually use the fetch result to verify data flows through
      if (raw.kind !== "json") throw new Error("Expected JSON");
      return raw.data as NormalizedEvent[];
    },

    normalize(evts: NormalizedEvent[]): NormalizedEvent[] {
      return evts;
    },
  };
}

/** Create a mock adapter that throws during fetch */
function createFailingAdapter(name: string): SourceAdapter<never> {
  return {
    name,
    priority: 1,
    fetchConfig: { kind: "api", baseUrl: "https://fail.test", auth: { kind: "none" } },

    async fetch(): Promise<FetchResult> {
      throw new Error(`${name} fetch failed`);
    },

    parse(): never[] {
      return [];
    },

    normalize(): NormalizedEvent[] {
      return [];
    },
  };
}

function makeNormalizedEvent(overrides: Partial<NormalizedEvent> = {}): NormalizedEvent {
  return {
    sourceId: "mock:1",
    sourceName: "mock-source",
    title: "Mock Event",
    artists: ["Mock Artist"],
    venue: { name: "Mock Venue", city: "Seattle" },
    eventDate: "2026-05-01",
    ...overrides,
  };
}

describe("runPipeline", () => {
  it("should process all registered sources and store events", async () => {
    const registry = new SourceRegistry();
    registry.register(
      createMockAdapter("source-a", 5, [
        makeNormalizedEvent({ sourceId: "a:1", sourceName: "source-a", title: "Event A" }),
      ])
    );
    registry.register(
      createMockAdapter("source-b", 3, [
        makeNormalizedEvent({
          sourceId: "b:1",
          sourceName: "source-b",
          title: "Event B",
          eventDate: "2026-05-02",
        }),
      ])
    );

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    expect(result.sourceResults).toHaveLength(2);
    expect(result.totalEvents).toBe(2);
    expect(result.totalCreated).toBe(2);
    expect(result.totalErrors).toBe(0);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(2);
  });

  it("should filter to a single source with --source option", async () => {
    const registry = new SourceRegistry();
    registry.register(
      createMockAdapter("source-a", 5, [
        makeNormalizedEvent({ sourceId: "a:1", sourceName: "source-a" }),
      ])
    );
    registry.register(
      createMockAdapter("source-b", 3, [
        makeNormalizedEvent({ sourceId: "b:1", sourceName: "source-b", eventDate: "2026-05-02" }),
      ])
    );

    const result = await runPipeline(registry, db, { source: "source-a", artifactsDir: tmpArtifactsDir });

    expect(result.sourceResults).toHaveLength(1);
    expect(result.sourceResults[0].source).toBe("source-a");
    expect(result.totalEvents).toBe(1);
    expect(result.totalCreated).toBe(1);
  });

  it("should throw for unknown source name", async () => {
    const registry = new SourceRegistry();
    registry.register(createMockAdapter("source-a", 5, []));

    await expect(
      runPipeline(registry, db, { source: "nonexistent", artifactsDir: tmpArtifactsDir })
    ).rejects.toThrow('Unknown source "nonexistent"');
  });

  it("should continue processing other sources when one fails", async () => {
    const registry = new SourceRegistry();
    registry.register(createFailingAdapter("failing-source"));
    registry.register(
      createMockAdapter("good-source", 5, [
        makeNormalizedEvent({ sourceId: "g:1", sourceName: "good-source" }),
      ])
    );

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    expect(result.sourceResults).toHaveLength(2);

    const failed = result.sourceResults.find((r) => r.source === "failing-source");
    expect(failed?.error).toBeTruthy();
    expect(failed?.eventCount).toBe(0);

    const good = result.sourceResults.find((r) => r.source === "good-source");
    expect(good?.error).toBeUndefined();
    expect(good?.storeResult.created).toBe(1);

    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(1);
  });

  it("should handle empty source registry", async () => {
    const registry = new SourceRegistry();
    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    expect(result.sourceResults).toHaveLength(0);
    expect(result.totalEvents).toBe(0);
  });

  it("should handle source returning zero events", async () => {
    const registry = new SourceRegistry();
    registry.register(createMockAdapter("empty-source", 5, []));

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    expect(result.sourceResults).toHaveLength(1);
    expect(result.sourceResults[0].eventCount).toBe(0);
    expect(result.totalCreated).toBe(0);
  });

  it("should link cross-source events with matching title at same venue+date", async () => {
    const registry = new SourceRegistry();

    // Both sources report the same event (same title, venue, date)
    registry.register(
      createMockAdapter("source-low", 3, [
        makeNormalizedEvent({
          sourceId: "low:1",
          sourceName: "source-low",
          title: "Fleet Foxes Live",
          venue: { name: "The Croc", city: "Seattle" },
          eventDate: "2026-06-01",
        }),
      ])
    );
    registry.register(
      createMockAdapter("source-high", 8, [
        makeNormalizedEvent({
          sourceId: "high:1",
          sourceName: "source-high",
          title: "Fleet Foxes Live",
          venue: { name: "The Croc", city: "Seattle" },
          eventDate: "2026-06-01",
        }),
      ])
    );

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    // Should only have 1 event (same title matched)
    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(1);

    // Provenance from both sources
    const provenance = await db.select().from(eventSources);
    expect(provenance).toHaveLength(2);

    // Totals: 1 created + 1 updated (high priority updates low)
    expect(result.totalCreated).toBe(1);
    expect(result.totalUpdated).toBe(1);
  });

  it("should keep distinct events at the same venue+date with different titles", async () => {
    const registry = new SourceRegistry();

    registry.register(
      createMockAdapter("source-a", 5, [
        makeNormalizedEvent({
          sourceId: "a:1",
          sourceName: "source-a",
          title: "Matinee Show",
          venue: { name: "The Croc", city: "Seattle" },
          eventDate: "2026-06-01",
        }),
        makeNormalizedEvent({
          sourceId: "a:2",
          sourceName: "source-a",
          title: "Evening Show",
          venue: { name: "The Croc", city: "Seattle" },
          eventDate: "2026-06-01",
        }),
      ])
    );

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    // Both events should exist — different titles, same venue+date
    const allEvents = await db.select().from(events);
    expect(allEvents).toHaveLength(2);
    expect(result.totalCreated).toBe(2);
  });

  it("should return correct aggregate totals", async () => {
    const registry = new SourceRegistry();
    registry.register(
      createMockAdapter("src", 5, [
        makeNormalizedEvent({ sourceId: "s:1", sourceName: "src", eventDate: "2026-05-01" }),
        makeNormalizedEvent({ sourceId: "s:2", sourceName: "src", eventDate: "2026-05-02" }),
        makeNormalizedEvent({ sourceId: "s:3", sourceName: "src", eventDate: "2026-05-03" }),
      ])
    );

    const result = await runPipeline(registry, db, { artifactsDir: tmpArtifactsDir });

    expect(result.totalEvents).toBe(3);
    expect(result.totalCreated).toBe(3);
    expect(result.totalUpdated).toBe(0);
    expect(result.totalSkipped).toBe(0);
    expect(result.totalLinked).toBe(0);
  });
});
