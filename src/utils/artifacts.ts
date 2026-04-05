import { mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, unlinkSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { createLogger } from "./logger";

const logger = createLogger("artifacts");

/**
 * Phase numbers and their artifact filenames.
 *
 * Each phase persists its output as a JSON (or HTML) artifact.
 * Later phases can read from earlier ones, enabling re-runs from mid-pipeline.
 *
 *   01-fetch.{html|json}   — raw HTTP response
 *   02-parsed.json         — source-specific parsed events
 *   03-normalized.json     — universal schema events (post artist/venue cleaning)
 *   04-artist-matching.json
 *   05-venue-matching.json
 *   06-store-result.json
 */
export type Phase = "fetch" | "parse" | "normalize" | "artist-match" | "venue-match" | "store";

const PHASE_ORDER: Phase[] = ["fetch", "parse", "normalize", "artist-match", "venue-match", "store"];

export function phaseIndex(phase: Phase): number {
  return PHASE_ORDER.indexOf(phase);
}

export function phaseAfter(phase: Phase): Phase | undefined {
  const idx = phaseIndex(phase);
  return idx < PHASE_ORDER.length - 1 ? PHASE_ORDER[idx + 1] : undefined;
}

// ──── Artifact file naming ────

function fetchFileName(kind: "html" | "json"): string {
  return `01-fetch.${kind}`;
}

const ARTIFACT_FILES: Record<Exclude<Phase, "fetch">, string> = {
  "parse": "02-parsed.json",
  "normalize": "03-normalized.json",
  "artist-match": "04-artist-matching.json",
  "venue-match": "05-venue-matching.json",
  "store": "06-store-result.json",
};

// ──── ArtifactWriter ────

/**
 * Manages artifact I/O for pipeline runs.
 *
 * Directory structure:
 *   artifacts/
 *     runs/
 *       2026-03-22T17-10-28/
 *         songkick/
 *           01-fetch.html
 *           02-parsed.json
 *           ...
 *         showbox/
 *           ...
 *         pipeline-summary.json
 *     latest -> runs/2026-03-22T17-10-28   (symlink)
 *     sources/
 *       songkick/
 *         latest -> ../../runs/2026-03-22T17-10-28/songkick  (symlink)
 *       showbox/
 *         latest -> ../../runs/2026-03-22T17-10-28/showbox
 */
export class ArtifactWriter {
  readonly baseDir: string;
  readonly runId: string;
  readonly runDir: string;

  constructor(baseDir: string, runId?: string) {
    this.baseDir = resolve(baseDir);
    this.runId = runId ?? new Date().toISOString().replace(/[:.]/g, "-");
    this.runDir = join(this.baseDir, "runs", this.runId);
    mkdirSync(this.runDir, { recursive: true });
    logger.info({ runDir: this.runDir }, "Artifact directory created");
  }

  // ──── Write methods ────

  saveFetchResult(sourceName: string, kind: "html" | "json", body: string | unknown): string {
    const dir = this.sourceRunDir(sourceName);
    const filePath = join(dir, fetchFileName(kind));
    const content = kind === "html" ? (body as string) : JSON.stringify(body, null, 2);
    writeFileSync(filePath, content, "utf-8");
    this.updateSourceSymlink(sourceName);
    logger.debug({ source: sourceName, path: filePath }, "Saved fetch artifact");
    return filePath;
  }

  saveParsedEvents(sourceName: string, events: unknown[]): string {
    return this.saveJson(sourceName, "parse", events);
  }

  saveNormalizedEvents(sourceName: string, events: unknown[]): string {
    return this.saveJson(sourceName, "normalize", events);
  }

  saveArtistMatchResult(sourceName: string, result: unknown): string {
    return this.saveJson(sourceName, "artist-match", result);
  }

  saveVenueMatchResult(sourceName: string, result: unknown): string {
    return this.saveJson(sourceName, "venue-match", result);
  }

  saveStoreResult(sourceName: string, result: unknown): string {
    return this.saveJson(sourceName, "store", result);
  }

  savePipelineSummary(result: unknown): string {
    const filePath = join(this.runDir, "pipeline-summary.json");
    writeFileSync(filePath, JSON.stringify(result, null, 2), "utf-8");
    this.updateLatestRunSymlink();
    logger.debug({ path: filePath }, "Saved pipeline summary artifact");
    return filePath;
  }

  // ──── Read methods (for resuming from a phase) ────

  /**
   * Read the latest artifact for a source + phase.
   * Searches: current run → all previous runs (most recent first).
   */
  readPhaseArtifact(sourceName: string, phase: Phase): unknown | null {
    for (const dir of this.allSourceDirs(sourceName)) {
      const result = this.readFromDir(dir, phase);
      if (result !== null) return result;
    }
    return null;
  }

  /**
   * Read fetch result (special case: could be .html or .json).
   * Searches: current run → all previous runs (most recent first).
   */
  readFetchArtifact(sourceName: string): { kind: "html" | "json"; body: string } | null {
    for (const dir of this.allSourceDirs(sourceName)) {
      const htmlPath = join(dir, fetchFileName("html"));
      if (existsSync(htmlPath)) {
        return { kind: "html", body: readFileSync(htmlPath, "utf-8") };
      }
      const jsonPath = join(dir, fetchFileName("json"));
      if (existsSync(jsonPath)) {
        return { kind: "json", body: readFileSync(jsonPath, "utf-8") };
      }
    }
    return null;
  }

  /**
   * Check if a phase artifact exists for a source.
   */
  hasPhaseArtifact(sourceName: string, phase: Phase): boolean {
    return this.readPhaseArtifact(sourceName, phase) !== null;
  }

  // ──── Internal helpers ────

  private saveJson(sourceName: string, phase: Exclude<Phase, "fetch">, data: unknown): string {
    const dir = this.sourceRunDir(sourceName);
    const filePath = join(dir, ARTIFACT_FILES[phase]);
    writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
    this.updateSourceSymlink(sourceName);
    logger.debug({ source: sourceName, phase, path: filePath }, "Saved artifact");
    return filePath;
  }

  private readFromDir(dir: string, phase: Phase): unknown | null {
    if (phase === "fetch") return null; // use readFetchArtifact instead
    const filePath = join(dir, ARTIFACT_FILES[phase]);
    if (!existsSync(filePath)) return null;
    try {
      return JSON.parse(readFileSync(filePath, "utf-8"));
    } catch {
      logger.warn({ path: filePath }, "Failed to read artifact");
      return null;
    }
  }

  /**
   * All directories that might contain artifacts for a source,
   * ordered: current run first, then all previous runs newest-first.
   */
  private allSourceDirs(sourceName: string): string[] {
    const dirs: string[] = [join(this.runDir, sourceName)];
    const runsDir = join(this.baseDir, "runs");
    if (existsSync(runsDir)) {
      const runs = readdirSync(runsDir)
        .filter((d) => d !== this.runId)
        .sort()
        .reverse(); // newest first
      for (const run of runs) {
        dirs.push(join(runsDir, run, sourceName));
      }
    }
    return dirs;
  }

  private sourceRunDir(sourceName: string): string {
    const dir = join(this.runDir, sourceName);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * Point `sources/{name}/latest` → `../../runs/{runId}/{name}`
   */
  private updateSourceSymlink(sourceName: string): void {
    const linkDir = join(this.baseDir, "sources", sourceName);
    mkdirSync(linkDir, { recursive: true });
    const linkPath = join(linkDir, "latest");
    const target = join("../../runs", this.runId, sourceName);
    try {
      if (existsSync(linkPath)) unlinkSync(linkPath);
      symlinkSync(target, linkPath);
    } catch (err) {
      logger.debug({ error: err, linkPath }, "Could not update source symlink");
    }
  }

  /**
   * Point `latest` → `runs/{runId}`
   */
  private updateLatestRunSymlink(): void {
    const linkPath = join(this.baseDir, "latest");
    const target = join("runs", this.runId);
    try {
      if (existsSync(linkPath)) unlinkSync(linkPath);
      symlinkSync(target, linkPath);
    } catch (err) {
      logger.debug({ error: err, linkPath }, "Could not update latest run symlink");
    }
  }
}

// ──── Standalone reader (no write context needed) ────

/**
 * Read the latest artifact for a source without creating a new run.
 */
export function readLatestArtifact(
  baseDir: string,
  sourceName: string,
  phase: Phase
): unknown | null {
  const latestDir = join(resolve(baseDir), "sources", sourceName, "latest");
  if (phase === "fetch") return null;
  const filePath = join(latestDir, ARTIFACT_FILES[phase]);
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}
