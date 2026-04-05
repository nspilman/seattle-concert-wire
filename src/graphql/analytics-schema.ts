/**
 * Analytics GraphQL types and queries.
 *
 * Provides all the data needed for the 4 analytics dashboards:
 *   /analytics/health   — Pipeline run history, phase timing, error rates
 *   /analytics/quality  — Field completeness, dedup stats, provenance coverage
 *   /analytics/content  — Event distribution, venue rankings, artist frequency
 *   /analytics/sources  — Source comparison, overlap matrix, provenance wins
 */
import SchemaBuilder from "@pothos/core";
import { sql, eq, and, gte, lte, asc, desc, inArray, count } from "drizzle-orm";
import type { Database } from "../db/client";
import {
  events,
  venues,
  artists,
  sources,
  eventArtists,
  eventSources,
  eventFieldProvenance,
  pipelineRuns,
  sourceRuns,
} from "../db/schema";

export function registerAnalyticsTypes(builder: any) {
  // ──── Pipeline Run History ────

  const PipelineRunType = builder.objectRef<typeof pipelineRuns.$inferSelect>("PipelineRun");
  const SourceRunType = builder.objectRef<typeof sourceRuns.$inferSelect>("SourceRun");

  builder.objectType(PipelineRunType, {
    fields: (t: any) => ({
      id: t.exposeInt("id"),
      runId: t.exposeString("runId"),
      startedAt: t.exposeString("startedAt"),
      durationMs: t.exposeInt("durationMs"),
      sourceCount: t.exposeInt("sourceCount"),
      totalEvents: t.exposeInt("totalEvents"),
      totalCreated: t.exposeInt("totalCreated"),
      totalUpdated: t.exposeInt("totalUpdated"),
      totalLinked: t.exposeInt("totalLinked"),
      totalSkipped: t.exposeInt("totalSkipped"),
      totalErrors: t.exposeInt("totalErrors"),
      fromPhase: t.exposeString("fromPhase"),
      artifactDir: t.string({ resolve: (r: any) => r.artifactDir ?? null, nullable: true }),
      sourceRuns: t.field({
        type: [SourceRunType],
        resolve: async (run: any, _args: any, ctx: any) => {
          return ctx.db
            .select()
            .from(sourceRuns)
            .where(eq(sourceRuns.pipelineRunId, run.id))
            .orderBy(asc(sourceRuns.sourceName));
        },
      }),
    }),
  });

  builder.objectType(SourceRunType, {
    fields: (t: any) => ({
      id: t.exposeInt("id"),
      sourceName: t.exposeString("sourceName"),
      durationMs: t.exposeInt("durationMs"),
      eventCount: t.exposeInt("eventCount"),
      created: t.exposeInt("created"),
      updated: t.exposeInt("updated"),
      linked: t.exposeInt("linked"),
      skipped: t.exposeInt("skipped"),
      errors: t.exposeInt("errors"),
      fetchMs: t.int({ resolve: (r: any) => r.fetchMs ?? null, nullable: true }),
      parseMs: t.int({ resolve: (r: any) => r.parseMs ?? null, nullable: true }),
      normalizeMs: t.int({ resolve: (r: any) => r.normalizeMs ?? null, nullable: true }),
      artistMatchMs: t.int({ resolve: (r: any) => r.artistMatchMs ?? null, nullable: true }),
      venueMatchMs: t.int({ resolve: (r: any) => r.venueMatchMs ?? null, nullable: true }),
      storeMs: t.int({ resolve: (r: any) => r.storeMs ?? null, nullable: true }),
      fetchBytes: t.int({ resolve: (r: any) => r.fetchBytes ?? null, nullable: true }),
      error: t.string({ resolve: (r: any) => r.error ?? null, nullable: true }),
      dropped: t.int({ resolve: (r: any) => r.dropped ?? 0, nullable: true }),
      warnings: t.int({ resolve: (r: any) => r.warnings ?? 0, nullable: true }),
    }),
  });

  // ──── Analytics Aggregate Types ────

  const SourceEventCountType = builder.simpleObject("SourceEventCount", {
    fields: (t: any) => ({
      sourceName: t.string(),
      eventCount: t.int(),
    }),
  });

  const VenueEventCountType = builder.simpleObject("VenueEventCount", {
    fields: (t: any) => ({
      venueName: t.string(),
      venueSlug: t.string(),
      eventCount: t.int(),
    }),
  });

  const DayOfWeekCountType = builder.simpleObject("DayOfWeekCount", {
    fields: (t: any) => ({
      dayOfWeek: t.int(),
      dayName: t.string(),
      eventCount: t.int(),
    }),
  });

  const FieldCompletenessType = builder.simpleObject("FieldCompleteness", {
    fields: (t: any) => ({
      fieldName: t.string(),
      totalEvents: t.int(),
      filledCount: t.int(),
      fillRate: t.float(),
    }),
  });

  const SourceFieldCompletenessType = builder.simpleObject("SourceFieldCompleteness", {
    fields: (t: any) => ({
      sourceName: t.string(),
      fieldName: t.string(),
      totalEvents: t.int(),
      filledCount: t.int(),
      fillRate: t.float(),
    }),
  });

  const SourceOverlapType = builder.simpleObject("SourceOverlap", {
    fields: (t: any) => ({
      source1: t.string(),
      source2: t.string(),
      sharedEvents: t.int(),
    }),
  });

  const ProvenanceWinType = builder.simpleObject("ProvenanceWin", {
    fields: (t: any) => ({
      sourceName: t.string(),
      fieldName: t.string(),
      wins: t.int(),
      total: t.int(),
      winRate: t.float(),
    }),
  });

  const MultiSourceEventType = builder.simpleObject("MultiSourceEvent", {
    fields: (t: any) => ({
      eventId: t.int(),
      title: t.string(),
      sourceCount: t.int(),
      sourceNames: t.stringList(),
    }),
  });

  const ArtistFrequencyType = builder.simpleObject("ArtistFrequency", {
    fields: (t: any) => ({
      artistName: t.string(),
      artistSlug: t.string(),
      eventCount: t.int(),
      venueCount: t.int(),
    }),
  });

  const DateEventCountType = builder.simpleObject("DateEventCount", {
    fields: (t: any) => ({
      date: t.string(),
      eventCount: t.int(),
    }),
  });

  const SourceExclusivityType = builder.simpleObject("SourceExclusivity", {
    fields: (t: any) => ({
      sourceName: t.string(),
      exclusiveEvents: t.int(),
      totalEvents: t.int(),
      exclusivityRate: t.float(),
    }),
  });

  const NearDuplicateType = builder.simpleObject("NearDuplicate", {
    fields: (t: any) => ({
      eventId1: t.int(),
      title1: t.string(),
      eventId2: t.int(),
      title2: t.string(),
      venueName: t.string(),
      eventDate: t.string(),
    }),
  });

  const SourceHealthType = builder.simpleObject("SourceHealth", {
    fields: (t: any) => ({
      sourceName: t.string(),
      latestEventCount: t.int(),
      avgEventCount: t.float(),
      lastRunAt: t.string({ nullable: true }),
      dropped: t.int(),
      warnings: t.int(),
      status: t.string(), // "healthy" | "warning" | "critical"
      message: t.string(),
    }),
  });

  return {
    PipelineRunType,
    SourceRunType,
    SourceEventCountType,
    VenueEventCountType,
    DayOfWeekCountType,
    FieldCompletenessType,
    SourceFieldCompletenessType,
    SourceOverlapType,
    ProvenanceWinType,
    MultiSourceEventType,
    ArtistFrequencyType,
    DateEventCountType,
    SourceExclusivityType,
    NearDuplicateType,
    SourceHealthType,
  };
}

export function registerAnalyticsQueries(builder: any, types: ReturnType<typeof registerAnalyticsTypes>) {
  return {
    // ──── Health Dashboard ────

    pipelineRuns: builder.queryField("pipelineRuns", (t: any) =>
      t.field({
        type: [types.PipelineRunType],
        args: {
          limit: t.arg.int({ required: false }),
        },
        resolve: async (_root: any, args: any, ctx: any) => {
          return ctx.db
            .select()
            .from(pipelineRuns)
            .orderBy(desc(pipelineRuns.id))
            .limit(args.limit ?? 20);
        },
      })
    ),

    // ──── Content Analytics ────

    eventsPerSource: builder.queryField("eventsPerSource", (t: any) =>
      t.field({
        type: [types.SourceEventCountType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT s.name as source_name, COUNT(DISTINCT es.event_id) as event_count
            FROM event_sources es
            JOIN sources s ON s.id = es.source_id
            GROUP BY s.name
            ORDER BY event_count DESC
          `);
          return rows.map((r: any) => ({
            sourceName: r.source_name,
            eventCount: r.event_count,
          }));
        },
      })
    ),

    eventsPerVenue: builder.queryField("eventsPerVenue", (t: any) =>
      t.field({
        type: [types.VenueEventCountType],
        args: {
          limit: t.arg.int({ required: false }),
        },
        resolve: async (_root: any, args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT v.name as venue_name, v.slug as venue_slug, COUNT(*) as event_count
            FROM events e
            JOIN venues v ON v.id = e.venue_id
            GROUP BY v.id
            ORDER BY event_count DESC
            LIMIT ${args.limit ?? 20}
          `);
          return rows.map((r: any) => ({
            venueName: r.venue_name,
            venueSlug: r.venue_slug,
            eventCount: r.event_count,
          }));
        },
      })
    ),

    eventsPerDayOfWeek: builder.queryField("eventsPerDayOfWeek", (t: any) =>
      t.field({
        type: [types.DayOfWeekCountType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
          const rows = await ctx.db.all(sql`
            SELECT CAST(strftime('%w', event_date) AS INTEGER) as dow, COUNT(*) as event_count
            FROM events
            GROUP BY dow
            ORDER BY dow
          `);
          return rows.map((r: any) => ({
            dayOfWeek: r.dow,
            dayName: dayNames[r.dow],
            eventCount: r.event_count,
          }));
        },
      })
    ),

    eventsPerDate: builder.queryField("eventsPerDate", (t: any) =>
      t.field({
        type: [types.DateEventCountType],
        args: {
          dateFrom: t.arg.string({ required: false }),
          dateTo: t.arg.string({ required: false }),
        },
        resolve: async (_root: any, args: any, ctx: any) => {
          const conditions: string[] = [];
          if (args.dateFrom) conditions.push(`event_date >= '${args.dateFrom}'`);
          if (args.dateTo) conditions.push(`event_date <= '${args.dateTo}'`);
          const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
          const rows = await ctx.db.all(sql.raw(`
            SELECT event_date as date, COUNT(*) as event_count
            FROM events
            ${where}
            GROUP BY event_date
            ORDER BY event_date
          `));
          return rows.map((r: any) => ({
            date: r.date,
            eventCount: r.event_count,
          }));
        },
      })
    ),

    topArtists: builder.queryField("topArtists", (t: any) =>
      t.field({
        type: [types.ArtistFrequencyType],
        args: {
          limit: t.arg.int({ required: false }),
        },
        resolve: async (_root: any, args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT a.name as artist_name, a.slug as artist_slug,
                   COUNT(DISTINCT ea.event_id) as event_count,
                   COUNT(DISTINCT e.venue_id) as venue_count
            FROM artists a
            JOIN event_artists ea ON ea.artist_id = a.id
            JOIN events e ON e.id = ea.event_id
            GROUP BY a.id
            ORDER BY event_count DESC
            LIMIT ${args.limit ?? 20}
          `);
          return rows.map((r: any) => ({
            artistName: r.artist_name,
            artistSlug: r.artist_slug,
            eventCount: r.event_count,
            venueCount: r.venue_count,
          }));
        },
      })
    ),

    // ──── Quality Dashboard ────

    fieldCompleteness: builder.queryField("fieldCompleteness", (t: any) =>
      t.field({
        type: [types.FieldCompletenessType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT
              COUNT(*) as total,
              SUM(CASE WHEN image_url IS NOT NULL AND image_url != '' THEN 1 ELSE 0 END) as has_image,
              SUM(CASE WHEN description IS NOT NULL AND description != '' THEN 1 ELSE 0 END) as has_desc,
              SUM(CASE WHEN start_time IS NOT NULL AND start_time != '' THEN 1 ELSE 0 END) as has_time,
              SUM(CASE WHEN event_url IS NOT NULL AND event_url != '' THEN 1 ELSE 0 END) as has_url
            FROM events
          `);
          const r = rows[0] as any;
          const total = r.total;
          return [
            { fieldName: "imageUrl", totalEvents: total, filledCount: r.has_image, fillRate: r.has_image / total },
            { fieldName: "description", totalEvents: total, filledCount: r.has_desc, fillRate: r.has_desc / total },
            { fieldName: "startTime", totalEvents: total, filledCount: r.has_time, fillRate: r.has_time / total },
            { fieldName: "eventUrl", totalEvents: total, filledCount: r.has_url, fillRate: r.has_url / total },
          ];
        },
      })
    ),

    fieldCompletenessBySource: builder.queryField("fieldCompletenessBySource", (t: any) =>
      t.field({
        type: [types.SourceFieldCompletenessType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT
              s.name as source_name,
              efp.field_name,
              COUNT(*) as total,
              SUM(CASE WHEN efp.value IS NOT NULL AND efp.value != '' THEN 1 ELSE 0 END) as filled
            FROM event_field_provenance efp
            JOIN sources s ON s.id = efp.source_id
            GROUP BY s.name, efp.field_name
            ORDER BY s.name, efp.field_name
          `);
          return rows.map((r: any) => ({
            sourceName: r.source_name,
            fieldName: r.field_name,
            totalEvents: r.total,
            filledCount: r.filled,
            fillRate: r.total > 0 ? r.filled / r.total : 0,
          }));
        },
      })
    ),

    multiSourceEvents: builder.queryField("multiSourceEvents", (t: any) =>
      t.field({
        type: [types.MultiSourceEventType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT e.id as event_id, e.title,
                   COUNT(DISTINCT es.source_id) as source_count,
                   GROUP_CONCAT(DISTINCT s.name) as source_names
            FROM events e
            JOIN event_sources es ON es.event_id = e.id
            JOIN sources s ON s.id = es.source_id
            GROUP BY e.id
            HAVING source_count > 1
            ORDER BY source_count DESC
          `);
          return rows.map((r: any) => ({
            eventId: r.event_id,
            title: r.title,
            sourceCount: r.source_count,
            sourceNames: r.source_names.split(","),
          }));
        },
      })
    ),

    // ──── Source Comparison Dashboard ────

    sourceOverlap: builder.queryField("sourceOverlap", (t: any) =>
      t.field({
        type: [types.SourceOverlapType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT s1.name as source1, s2.name as source2, COUNT(*) as shared_events
            FROM event_sources es1
            JOIN event_sources es2 ON es1.event_id = es2.event_id AND es1.source_id < es2.source_id
            JOIN sources s1 ON s1.id = es1.source_id
            JOIN sources s2 ON s2.id = es2.source_id
            GROUP BY s1.name, s2.name
            ORDER BY shared_events DESC
          `);
          return rows.map((r: any) => ({
            source1: r.source1,
            source2: r.source2,
            sharedEvents: r.shared_events,
          }));
        },
      })
    ),

    provenanceWinRates: builder.queryField("provenanceWinRates", (t: any) =>
      t.field({
        type: [types.ProvenanceWinType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT
              s.name as source_name,
              efp.field_name,
              SUM(CASE WHEN efp.is_winner = 1 THEN 1 ELSE 0 END) as wins,
              COUNT(*) as total
            FROM event_field_provenance efp
            JOIN sources s ON s.id = efp.source_id
            GROUP BY s.name, efp.field_name
            ORDER BY s.name, efp.field_name
          `);
          return rows.map((r: any) => ({
            sourceName: r.source_name,
            fieldName: r.field_name,
            wins: r.wins,
            total: r.total,
            winRate: r.total > 0 ? r.wins / r.total : 0,
          }));
        },
      })
    ),

    sourceExclusivity: builder.queryField("sourceExclusivity", (t: any) =>
      t.field({
        type: [types.SourceExclusivityType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          const rows = await ctx.db.all(sql`
            SELECT
              s.name as source_name,
              COUNT(DISTINCT es.event_id) as total_events,
              SUM(CASE WHEN single_source.cnt = 1 THEN 1 ELSE 0 END) as exclusive_events
            FROM event_sources es
            JOIN sources s ON s.id = es.source_id
            JOIN (
              SELECT event_id, COUNT(DISTINCT source_id) as cnt
              FROM event_sources
              GROUP BY event_id
            ) single_source ON single_source.event_id = es.event_id
            GROUP BY s.name
            ORDER BY total_events DESC
          `);
          return rows.map((r: any) => ({
            sourceName: r.source_name,
            totalEvents: r.total_events,
            exclusiveEvents: r.exclusive_events,
            exclusivityRate: r.total_events > 0 ? r.exclusive_events / r.total_events : 0,
          }));
        },
      })
    ),

    // ──── Summary stats ────

    analyticsSummary: builder.queryField("analyticsSummary", (t: any) =>
      t.field({
        type: builder.simpleObject("AnalyticsSummary", {
          fields: (t: any) => ({
            totalEvents: t.int(),
            totalVenues: t.int(),
            totalArtists: t.int(),
            totalSources: t.int(),
            multiSourceEvents: t.int(),
            latestRunId: t.string({ nullable: true }),
            latestRunAt: t.string({ nullable: true }),
            latestRunDurationMs: t.int({ nullable: true }),
          }),
        }),
        resolve: async (_root: any, _args: any, ctx: any) => {
          const [evtCount] = await ctx.db.all(sql`SELECT COUNT(*) as c FROM events`);
          const [venueCount] = await ctx.db.all(sql`SELECT COUNT(*) as c FROM venues`);
          const [artistCount] = await ctx.db.all(sql`SELECT COUNT(*) as c FROM artists`);
          const [sourceCount] = await ctx.db.all(sql`SELECT COUNT(*) as c FROM sources`);
          const [multiSrc] = await ctx.db.all(sql`
            SELECT COUNT(*) as c FROM (
              SELECT event_id FROM event_sources GROUP BY event_id HAVING COUNT(DISTINCT source_id) > 1
            )
          `);
          const latestRun = await ctx.db.all(sql`
            SELECT run_id, started_at, duration_ms FROM pipeline_runs ORDER BY id DESC LIMIT 1
          `);

          return {
            totalEvents: (evtCount as any).c,
            totalVenues: (venueCount as any).c,
            totalArtists: (artistCount as any).c,
            totalSources: (sourceCount as any).c,
            multiSourceEvents: (multiSrc as any).c,
            latestRunId: latestRun[0]?.run_id ?? null,
            latestRunAt: latestRun[0]?.started_at ?? null,
            latestRunDurationMs: latestRun[0]?.duration_ms ?? null,
          };
        },
      })
    ),

    // ──── Issues Dashboard ────

    nearDuplicates: builder.queryField("nearDuplicates", (t: any) =>
      t.field({
        type: [types.NearDuplicateType],
        args: {
          limit: t.arg.int({ required: false }),
        },
        resolve: async (_root: any, args: any, ctx: any) => {
          const limit = args.limit ?? 50;
          const rows = await ctx.db.all(sql`
            SELECT e1.id as event_id_1, e1.title as title1,
                   e2.id as event_id_2, e2.title as title2,
                   v.name as venue_name, e1.event_date
            FROM events e1
            JOIN events e2 ON e1.venue_id = e2.venue_id
              AND e1.event_date = e2.event_date
              AND e1.id < e2.id
            JOIN venues v ON v.id = e1.venue_id
            ORDER BY e1.event_date DESC
            LIMIT ${limit}
          `);
          return rows.map((r: any) => ({
            eventId1: r.event_id_1,
            title1: r.title1,
            eventId2: r.event_id_2,
            title2: r.title2,
            venueName: r.venue_name,
            eventDate: r.event_date,
          }));
        },
      })
    ),

    sourceHealth: builder.queryField("sourceHealth", (t: any) =>
      t.field({
        type: [types.SourceHealthType],
        resolve: async (_root: any, _args: any, ctx: any) => {
          // Get latest run ID
          const latestRun = await ctx.db.all(sql`
            SELECT id FROM pipeline_runs ORDER BY id DESC LIMIT 1
          `);
          if (!latestRun.length) return [];
          const latestRunId = (latestRun[0] as any).id;

          // Get per-source stats from latest run + trailing avg
          const rows = await ctx.db.all(sql`
            SELECT
              sr.source_name,
              sr.event_count as latest_event_count,
              sr.dropped,
              sr.warnings,
              pr.started_at as last_run_at,
              (
                SELECT AVG(sr2.event_count)
                FROM source_runs sr2
                WHERE sr2.source_name = sr.source_name
                  AND sr2.id != sr.id
                  AND sr2.error IS NULL
                ORDER BY sr2.id DESC
                LIMIT 3
              ) as avg_event_count
            FROM source_runs sr
            JOIN pipeline_runs pr ON pr.id = sr.pipeline_run_id
            WHERE sr.pipeline_run_id = ${latestRunId}
            ORDER BY sr.source_name
          `);

          return rows.map((r: any) => {
            const avg = r.avg_event_count ?? r.latest_event_count;
            let status = "healthy";
            let message = "All good";

            if (r.latest_event_count === 0 && avg >= 10) {
              status = "critical";
              message = `Returned 0 events (avg: ${Math.round(avg)})`;
            } else if (avg > 0 && r.latest_event_count < avg * 0.5) {
              status = "warning";
              message = `${r.latest_event_count} events vs avg ${Math.round(avg)}`;
            } else if (r.dropped > 0) {
              status = "warning";
              message = `${r.dropped} event(s) dropped by validation`;
            }

            return {
              sourceName: r.source_name,
              latestEventCount: r.latest_event_count,
              avgEventCount: avg,
              lastRunAt: r.last_run_at,
              dropped: r.dropped ?? 0,
              warnings: r.warnings ?? 0,
              status,
              message,
            };
          });
        },
      })
    ),
  };
}
