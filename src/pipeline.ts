import { cleanArtistName, type SourceRegistry, type AnySourceAdapter, type NormalizedEvent } from "./sources/types";
import type { FetchResult } from "./sources/types";
import type { Database } from "./db/client";
import { storeEvents, type StoreResult } from "./steps/store";
import { resolveArtists, type ArtistMatchResult } from "./steps/artist-matcher";
import { validateEvents } from "./steps/validator";
import { resolveVenues, type VenueMatchResult } from "./steps/venue-matcher";
import { ArtifactWriter, type Phase, phaseIndex } from "./utils/artifacts";
import { createLogger, generateRunId, elapsed } from "./utils/logger";
import { pipelineRuns, sourceRuns } from "./db/schema";
import {
  withSpan,
  withSpanSync,
  pipelineRunCounter,
  pipelineRunDuration,
  eventsProcessed,
  eventsStored,
  phaseDuration,
  sourceEventGauge,
} from "./utils/telemetry";

const logger = createLogger("pipeline");

export interface PipelineResult {
  runId: string;
  runDir: string;
  durationMs: number;
  sourceResults: Array<{
    source: string;
    eventCount: number;
    durationMs: number;
    storeResult: StoreResult;
    phasesRun: Phase[];
    phasesSkipped: Phase[];
    phaseTimings: Record<string, number>;
    validation?: { errors: number; warnings: number };
    error?: string;
  }>;
  totalEvents: number;
  totalCreated: number;
  totalUpdated: number;
  totalSkipped: number;
  totalLinked: number;
  totalErrors: number;
}

export interface PipelineOptions {
  /** Run only a specific source by name */
  source?: string;
  /** Base directory for artifact output (default: ./artifacts) */
  artifactsDir?: string;
  /**
   * Start from this phase, reading earlier phases from artifacts.
   * e.g., --from-phase=normalize will read 02-parsed.json and re-run normalize onwards.
   */
  fromPhase?: Phase;
}

const EMPTY_STORE: StoreResult = { created: 0, updated: 0, skipped: 0, linked: 0, errors: 0 };

/**
 * Run the scraping pipeline with phase-level idempotency.
 *
 * Each phase persists its output as an artifact. When `fromPhase` is set,
 * earlier phases are loaded from the latest artifacts instead of re-run.
 *
 * Phases:
 *   1. fetch      — HTTP GET from source
 *   2. parse      — extract source-specific raw events
 *   3. normalize  — map to universal schema + clean artists
 *   4. artist-match — deduplicate artist names
 *   5. venue-match  — deduplicate venue names
 *   6. store      — upsert into DB with provenance
 */
export async function runPipeline(
  registry: SourceRegistry,
  db: Database,
  options: PipelineOptions = {}
): Promise<PipelineResult> {
  const runId = generateRunId();
  const pipelineStart = performance.now();

  return withSpan("pipeline.run", { "pipeline.run_id": runId }, async (pipelineSpan) => {
    const adapters = options.source
      ? (() => {
          const adapter = registry.get(options.source!);
          if (!adapter) {
            throw new Error(
              `Unknown source "${options.source}". Available: ${registry.getNames().join(", ")}`
            );
          }
          return [adapter];
        })()
      : registry.getAll();

    const artifacts = new ArtifactWriter(options.artifactsDir ?? "./artifacts");
    const fromPhase = options.fromPhase ?? "fetch";
    const fromIdx = phaseIndex(fromPhase);

    // Bind runId to all subsequent log lines
    const log = logger.child({ runId });

    pipelineSpan.setAttribute("pipeline.source_count", adapters.length);
    pipelineSpan.setAttribute("pipeline.from_phase", fromPhase);

    log.info(
      {
        sources: adapters.map((a) => a.name),
        sourceCount: adapters.length,
        runDir: artifacts.runDir,
        fromPhase,
      },
      "Starting pipeline"
    );

    const result: PipelineResult = {
      runId,
      runDir: artifacts.runDir,
      durationMs: 0,
      sourceResults: [],
      totalEvents: 0,
      totalCreated: 0,
      totalUpdated: 0,
      totalSkipped: 0,
      totalLinked: 0,
      totalErrors: 0,
    };

    for (let i = 0; i < adapters.length; i++) {
      const adapter = adapters[i];

      // Rate-limit delay between sources that share the same host
      // (e.g. Tixr/DataDome blocks rapid back-to-back requests)
      if (i > 0 && fromIdx <= phaseIndex("fetch")) {
        const prevHost = getAdapterHost(adapters[i - 1]);
        const currHost = getAdapterHost(adapter);
        if (prevHost && currHost && prevHost === currHost) {
          const delayMs = 3000;
          log.debug({ source: adapter.name, host: currHost, delayMs }, "Inter-source delay (same host)");
          await new Promise((r) => setTimeout(r, delayMs));
        }
      }

      await processSource(adapter, {
        result,
        artifacts,
        fromPhase,
        fromIdx,
        db,
        log,
        runId,
      });
    }

    // ── Source health warnings ──
    for (const sr of result.sourceResults) {
      if (sr.eventCount === 0 && !sr.error) {
        log.warn({ source: sr.source }, "Source returned 0 events — may be broken");
      }
    }

    // ── Finalize ──
    result.durationMs = elapsed(pipelineStart);
    artifacts.savePipelineSummary(result);

    // ── Persist run history to DB ──
    try {
      const [runRow] = await db.insert(pipelineRuns).values({
        runId,
        startedAt: new Date().toISOString(),
        durationMs: result.durationMs,
        sourceCount: adapters.length,
        totalEvents: result.totalEvents,
        totalCreated: result.totalCreated,
        totalUpdated: result.totalUpdated,
        totalLinked: result.totalLinked,
        totalSkipped: result.totalSkipped,
        totalErrors: result.totalErrors,
        fromPhase,
        artifactDir: artifacts.runDir,
      }).returning();

      for (const sr of result.sourceResults) {
        await db.insert(sourceRuns).values({
          pipelineRunId: runRow.id,
          sourceName: sr.source,
          durationMs: sr.durationMs,
          eventCount: sr.eventCount,
          created: sr.storeResult.created,
          updated: sr.storeResult.updated,
          linked: sr.storeResult.linked,
          skipped: sr.storeResult.skipped,
          errors: sr.storeResult.errors,
          fetchMs: sr.phaseTimings.fetch ?? null,
          parseMs: sr.phaseTimings.parse ?? null,
          normalizeMs: sr.phaseTimings.normalize ?? null,
          artistMatchMs: sr.phaseTimings["artist-match"] ?? null,
          venueMatchMs: sr.phaseTimings["venue-match"] ?? null,
          storeMs: sr.phaseTimings.store ?? null,
          error: sr.error ?? null,
          dropped: sr.validation?.errors ?? 0,
          warnings: sr.validation?.warnings ?? 0,
        });
      }

      log.info({ pipelineRunDbId: runRow.id }, "Run history saved to DB");
    } catch (err) {
      log.warn({ err }, "Failed to save run history to DB (non-fatal)");
    }

    // OTel metrics
    pipelineRunCounter.add(1, { status: result.totalErrors > 0 ? "partial" : "success" });
    pipelineRunDuration.record(result.durationMs);

    pipelineSpan.setAttribute("pipeline.total_events", result.totalEvents);
    pipelineSpan.setAttribute("pipeline.created", result.totalCreated);
    pipelineSpan.setAttribute("pipeline.updated", result.totalUpdated);
    pipelineSpan.setAttribute("pipeline.linked", result.totalLinked);
    pipelineSpan.setAttribute("pipeline.errors", result.totalErrors);
    pipelineSpan.setAttribute("pipeline.duration_ms", result.durationMs);

    log.info(
      {
        durationMs: result.durationMs,
        totalEvents: result.totalEvents,
        created: result.totalCreated,
        updated: result.totalUpdated,
        skipped: result.totalSkipped,
        linked: result.totalLinked,
        errors: result.totalErrors,
        runDir: artifacts.runDir,
      },
      "Pipeline complete"
    );

    return result;
  });
}

// ── Per-source processing (extracted for readability) ──────────

interface SourceContext {
  result: PipelineResult;
  artifacts: ArtifactWriter;
  fromPhase: Phase;
  fromIdx: number;
  db: Database;
  log: any; // pino child logger
  runId: string;
}

/** Extract the hostname from an adapter's fetch URL for rate-limit grouping */
function getAdapterHost(adapter: AnySourceAdapter): string | null {
  try {
    const cfg = adapter.fetchConfig;
    const url = cfg.kind === "scrape" ? cfg.url : cfg.baseUrl;
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

async function processSource(adapter: AnySourceAdapter, ctx: SourceContext) {
  const { result, artifacts, fromPhase, fromIdx, db, log, runId } = ctx;

  await withSpan("pipeline.source", { "source.name": adapter.name, "pipeline.run_id": runId }, async (sourceSpan) => {
    const sourceStart = performance.now();
    const phasesRun: Phase[] = [];
    const phasesSkipped: Phase[] = [];
    const phaseTimings: Record<string, number> = {};
    const slog = log.child({ source: adapter.name });

    try {
      slog.info({ fromPhase }, "Processing source");

      // ──── Phase 1: Fetch ────
      let fetchResult: FetchResult;
      if (fromIdx > phaseIndex("fetch")) {
        const cached = artifacts.readFetchArtifact(adapter.name);
        if (!cached) {
          throw new Error(
            `No fetch artifact found for "${adapter.name}". Cannot resume from "${fromPhase}" without it. Run the full pipeline first.`
          );
        }
        const cachedUrl = adapter.fetchConfig.kind === "scrape" ? adapter.fetchConfig.url : adapter.fetchConfig.baseUrl;
        fetchResult =
          cached.kind === "html"
            ? { kind: "html", body: cached.body, url: cachedUrl, fetchedAt: new Date() }
            : { kind: "json", data: JSON.parse(cached.body), url: cachedUrl, fetchedAt: new Date() };
        phasesSkipped.push("fetch");
        slog.debug("Loaded fetch from artifact");
      } else {
        fetchResult = await withSpan("pipeline.phase.fetch", { "source.name": adapter.name }, async (span) => {
          const t = performance.now();
          const fr = await adapter.fetch();
          phaseTimings.fetch = elapsed(t);
          const size = fr.kind === "html" ? fr.body.length : JSON.stringify(fr.data).length;
          span.setAttribute("fetch.response_bytes", size);
          phaseDuration.record(phaseTimings.fetch, { phase: "fetch", source: adapter.name });
          slog.info({ durationMs: phaseTimings.fetch, responseBytes: size }, "Fetch complete");
          return fr;
        });
        artifacts.saveFetchResult(
          adapter.name,
          fetchResult.kind,
          fetchResult.kind === "html" ? fetchResult.body : fetchResult.data
        );
        phasesRun.push("fetch");
      }

      // ──── Phase 2: Parse ────
      let parsed: unknown[];
      if (fromIdx > phaseIndex("parse")) {
        const cached = artifacts.readPhaseArtifact(adapter.name, "parse");
        if (!cached) {
          throw new Error(
            `No parse artifact found for "${adapter.name}". Cannot resume from "${fromPhase}".`
          );
        }
        parsed = cached as unknown[];
        phasesSkipped.push("parse");
        slog.debug({ count: parsed.length }, "Loaded parsed from artifact");
      } else {
        parsed = withSpanSync("pipeline.phase.parse", { "source.name": adapter.name }, (span) => {
          const t = performance.now();
          const p = adapter.parse(fetchResult);
          phaseTimings.parse = elapsed(t);
          span.setAttribute("parse.event_count", p.length);
          phaseDuration.record(phaseTimings.parse, { phase: "parse", source: adapter.name });
          slog.info({ durationMs: phaseTimings.parse, eventCount: p.length }, "Parse complete");
          return p;
        });
        artifacts.saveParsedEvents(adapter.name, parsed);
        phasesRun.push("parse");
      }

      // ──── Phase 3: Normalize ────
      let normalized: NormalizedEvent[];
      if (fromIdx > phaseIndex("normalize")) {
        const cached = artifacts.readPhaseArtifact(adapter.name, "normalize");
        if (!cached) {
          throw new Error(
            `No normalize artifact found for "${adapter.name}". Cannot resume from "${fromPhase}".`
          );
        }
        normalized = cached as NormalizedEvent[];
        phasesSkipped.push("normalize");
        slog.debug({ count: normalized.length }, "Loaded normalized from artifact");
      } else {
        normalized = withSpanSync("pipeline.phase.normalize", { "source.name": adapter.name }, (span) => {
          const t = performance.now();
          const n = adapter.normalize(parsed as any);

          // Clean artist names (strip event-title prefixes like "An Evening With")
          for (const event of n) {
            event.artists = event.artists
              .map(cleanArtistName)
              .filter((a) => a.length > 0);
          }

          phaseTimings.normalize = elapsed(t);
          span.setAttribute("normalize.event_count", n.length);
          phaseDuration.record(phaseTimings.normalize, { phase: "normalize", source: adapter.name });
          slog.info({ durationMs: phaseTimings.normalize, eventCount: n.length }, "Normalize complete");
          return n;
        });
        artifacts.saveNormalizedEvents(adapter.name, normalized);
        phasesRun.push("normalize");
      }

      // ──── Validate (inline, not a full phase) ────
      const validation = validateEvents(normalized);
      if (validation.errors > 0 || validation.warnings > 0) {
        slog.info(
          { passed: validation.passed.length, dropped: validation.errors, warnings: validation.warnings },
          "Validation complete"
        );
        for (const issue of validation.issues.filter((i) => i.severity === "error")) {
          slog.warn({ rule: issue.rule, title: issue.eventTitle, value: issue.value }, "Event dropped by validation");
        }
      }
      normalized = validation.passed;

      // ──── Phase 4: Artist matching ────
      if (fromIdx > phaseIndex("artist-match")) {
        phasesSkipped.push("artist-match");
      } else {
        withSpanSync("pipeline.phase.artist_match", { "source.name": adapter.name }, (span) => {
          const t = performance.now();
          const allArtistNames = normalized.flatMap((e) => e.artists);
          const artistMatchResult = resolveArtists(allArtistNames);
          phaseTimings["artist-match"] = elapsed(t);
          span.setAttribute("artist_match.total", allArtistNames.length);
          span.setAttribute("artist_match.unique", artistMatchResult.uniqueCount);
          span.setAttribute("artist_match.exact", artistMatchResult.exactMatches);
          span.setAttribute("artist_match.fuzzy", artistMatchResult.fuzzyMatches);
          phaseDuration.record(phaseTimings["artist-match"], { phase: "artist-match", source: adapter.name });
          slog.info(
            { durationMs: phaseTimings["artist-match"], artists: allArtistNames.length, unique: artistMatchResult.uniqueCount, exactMatches: artistMatchResult.exactMatches, fuzzyMatches: artistMatchResult.fuzzyMatches },
            "Artist matching complete"
          );
          artifacts.saveArtistMatchResult(adapter.name, artistMatchResult);
        });
        phasesRun.push("artist-match");
      }

      // ──── Phase 5: Venue matching ────
      if (fromIdx > phaseIndex("venue-match")) {
        phasesSkipped.push("venue-match");
      } else {
        withSpanSync("pipeline.phase.venue_match", { "source.name": adapter.name }, (span) => {
          const t = performance.now();
          const allVenues = normalized.map((e) => ({
            name: e.venue.name,
            city: e.venue.city,
          }));
          const venueMatchResult = resolveVenues(allVenues);
          phaseTimings["venue-match"] = elapsed(t);
          span.setAttribute("venue_match.total", allVenues.length);
          span.setAttribute("venue_match.unique", venueMatchResult.uniqueCount);
          span.setAttribute("venue_match.exact", venueMatchResult.exactMatches);
          span.setAttribute("venue_match.fuzzy", venueMatchResult.fuzzyMatches);
          phaseDuration.record(phaseTimings["venue-match"], { phase: "venue-match", source: adapter.name });
          slog.info(
            { durationMs: phaseTimings["venue-match"], venues: allVenues.length, unique: venueMatchResult.uniqueCount, exactMatches: venueMatchResult.exactMatches, fuzzyMatches: venueMatchResult.fuzzyMatches },
            "Venue matching complete"
          );
          artifacts.saveVenueMatchResult(adapter.name, venueMatchResult);
        });
        phasesRun.push("venue-match");
      }

      // ──── Phase 6: Store ────
      const storeResult = await withSpan("pipeline.phase.store", { "source.name": adapter.name }, async (span) => {
        const t = performance.now();
        const sr = await storeEvents(db, normalized, adapter.priority);
        phaseTimings.store = elapsed(t);
        span.setAttribute("store.created", sr.created);
        span.setAttribute("store.updated", sr.updated);
        span.setAttribute("store.linked", sr.linked);
        span.setAttribute("store.skipped", sr.skipped);
        span.setAttribute("store.errors", sr.errors);
        phaseDuration.record(phaseTimings.store, { phase: "store", source: adapter.name });
        slog.info(
          {
            durationMs: phaseTimings.store,
            created: sr.created,
            updated: sr.updated,
            linked: sr.linked,
            skipped: sr.skipped,
            errors: sr.errors,
          },
          "Store complete"
        );
        return sr;
      });
      artifacts.saveStoreResult(adapter.name, storeResult);
      phasesRun.push("store");

      // ── Source-level metrics ──
      const sourceDuration = elapsed(sourceStart);
      eventsProcessed.add(normalized.length, { source: adapter.name });
      eventsStored.add(storeResult.created, { source: adapter.name, outcome: "created" });
      eventsStored.add(storeResult.updated, { source: adapter.name, outcome: "updated" });
      eventsStored.add(storeResult.linked, { source: adapter.name, outcome: "linked" });
      eventsStored.add(storeResult.skipped, { source: adapter.name, outcome: "skipped" });
      sourceEventGauge.add(normalized.length, { source: adapter.name });

      sourceSpan.setAttribute("source.event_count", normalized.length);
      sourceSpan.setAttribute("source.duration_ms", sourceDuration);

      slog.info(
        {
          eventCount: normalized.length,
          durationMs: sourceDuration,
          phaseTimings,
          phasesRun,
          phasesSkipped,
        },
        "Source complete"
      );

      result.sourceResults.push({
        source: adapter.name,
        eventCount: normalized.length,
        durationMs: sourceDuration,
        storeResult,
        phasesRun,
        phasesSkipped,
        phaseTimings,
        validation: { errors: validation.errors, warnings: validation.warnings },
      });

      result.totalEvents += normalized.length;
      result.totalCreated += storeResult.created;
      result.totalUpdated += storeResult.updated;
      result.totalSkipped += storeResult.skipped;
      result.totalLinked += storeResult.linked;
      result.totalErrors += storeResult.errors;
    } catch (err) {
      const sourceDuration = elapsed(sourceStart);
      slog.error(
        { err, durationMs: sourceDuration },
        "Source failed"
      );

      sourceSpan.setAttribute("source.error", true);

      result.sourceResults.push({
        source: adapter.name,
        eventCount: 0,
        durationMs: sourceDuration,
        storeResult: EMPTY_STORE,
        phasesRun,
        phasesSkipped,
        phaseTimings,
        error: err instanceof Error ? err.message : String(err),
      });

      result.totalErrors++;
    }
  });
}
