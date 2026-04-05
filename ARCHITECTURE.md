# bsky-venue-show-scraper — Architecture & Implementation Report

**Date**: 2026-03-22
**Status**: Full pipeline + GraphQL API + Web UI complete

---

## 1. Project Overview

A full-stack system that scrapes live music events from aggregator sites, normalizes and deduplicates them (with fuzzy artist/venue matching) into a Turso (libSQL/SQLite) database with full provenance tracking, then serves the data via a GraphQL API and React web UI.

**Inspired by**: [admiralbolt/sms](https://github.com/admiralbolt/sms) (Seattle Music Scene -- Django/Python)
**Rebuilt as**: Type-safe Node.js pipeline with hot-swappable source adapters, GraphQL API, and React frontend

---

## 2. Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js + TypeScript (strict mode) |
| Database | Turso (libSQL) via `@libsql/client` + `drizzle-orm` |
| HTTP | `axios` (API calls) + `cheerio` (HTML parsing) |
| GraphQL | `graphql-yoga` + `@pothos/core` |
| Web UI | React + Vite + Tailwind CSS + `react-router-dom` |
| CLI | `commander` |
| Logging | `pino` (structured JSON) |
| Testing | `vitest` |

---

## 3. Pipeline Architecture

```
┌─────────────────────────────────────────────────────┐
│  SourceRegistry                                      │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────┐  │
│  │  Songkick   │  │ Bandsintown  │  │  Future..  │  │
│  │  Adapter    │  │  Adapter     │  │  Adapter   │  │
│  └──────┬──────┘  └──────┬───────┘  └─────┬──────┘  │
│         │                │                │          │
│     fetch()          fetch()          fetch()        │
│     parse()          parse()          parse()        │
│     normalize()      normalize()      normalize()    │
└─────────┬────────────────┬────────────────┬──────────┘
          │                │                │
          ▼                ▼                ▼
     NormalizedEvent[] ─── merged ──► Artist Match
                                      Venue Match
                                          │
                                          ▼
                                     Store Step
                                     (dedupe + upsert)
                                          │
                                          ▼
                                     Turso DB
                                          │
                                          ▼
                                     GraphQL API
                                          │
                                          ▼
                                     React Web UI
```

### Pipeline Steps

| Step | Input | Output | Owner |
|------|-------|--------|-------|
| **Fetch** | Source config (URL, auth, etc.) | Raw HTML or JSON | Per-adapter |
| **Parse** | Raw response body | Source-specific typed event objects | Per-adapter |
| **Normalize** | Source-specific events | Universal `NormalizedEvent[]` | Per-adapter |
| **Artist Match** | Raw artist names | Canonical artist references (fuzzy dedup) | Shared step |
| **Venue Match** | Raw venue names | Canonical venue references (fuzzy dedup, per-city) | Shared step |
| **Store** | `NormalizedEvent[]` | `{ created, updated, skipped, linked, errors }` | Shared step |

Each source adapter encapsulates steps 1-3. The pipeline orchestrator iterates the registry and feeds results through matching and into the store. Errors in one source do not crash the pipeline.

### Artifact Persistence

Each pipeline run saves timestamped artifacts to `artifacts/`:
- `01-fetch.{html|json}` -- raw fetched data
- `02-parsed.json` -- source-specific parsed objects
- `03-normalized.json` -- universal NormalizedEvent objects
- `04-store-result.json` -- store step metrics
- `05-artist-matching.json` -- artist resolution details
- `06-venue-matching.json` -- venue resolution details
- `pipeline-summary.json` -- aggregate run summary

---

## 4. Core Type System -- Polymorphic Source Adapters

### The Generic Adapter Interface

```typescript
interface SourceAdapter<TRaw> {
  readonly name: string;
  readonly priority: number;
  readonly fetchConfig: FetchConfig;

  fetch(): Promise<FetchResult>;
  parse(raw: FetchResult): TRaw[];
  normalize(events: TRaw[]): NormalizedEvent[];
}
```

- **`TRaw`** is the source-specific raw event shape (e.g., `SongkickRawEvent`, `BandsintownRawEvent`)
- Type safety is preserved inside each adapter's `parse() -> normalize()` chain
- At the `normalize()` boundary, `TRaw` is erased into the universal `NormalizedEvent`

### Discriminated Fetch Strategies

```typescript
type FetchConfig = ApiFetchConfig | ScrapeFetchConfig;

// API sources (Bandsintown)
interface ApiFetchConfig {
  kind: "api";
  baseUrl: string;
  auth: ApiAuth;           // apiKey | bearer | none
  headers?: Record<string, string>;
  rateLimit?: { maxPerMinute: number };
}

// Scrape sources (Songkick)
interface ScrapeFetchConfig {
  kind: "scrape";
  url: string;
  selectors: Record<string, string>;
  pagination?: PaginationConfig;
}
```

### Hot-Swappable Registry

```typescript
class SourceRegistry {
  register(adapter: AnySourceAdapter): void;
  get(name: string): AnySourceAdapter | undefined;
  getAll(): AnySourceAdapter[];
  async processSource(adapter: AnySourceAdapter): Promise<NormalizedEvent[]>;
}
```

Adding a new source = one new folder in `src/sources/`, register in `registry.ts`. Zero pipeline code changes.

---

## 5. Graph Data Model (DB Schema)

```
  ┌──────────┐     SCRAPED_FROM     ┌──────────┐
  │  Event   │ ──────────────────── │  Source   │
  └──────────┘                      └──────────┘
       │  │
       │  │ HOSTED_AT
       │  ▼
       │  ┌──────────┐
       │  │  Venue    │
       │  └──────────┘
       │
       │ FEATURES_ARTIST
       ▼
  ┌──────────┐
  │  Artist   │
  └──────────┘
```

### Node Tables (4)

| Table | Key Columns |
|-------|-------------|
| `sources` | id, name (unique), priority, baseUrl, fetchConfigJson |
| `venues` | id, name, slug (unique), address, city, lat/lng |
| `artists` | id, name, slug (unique), imageUrl |
| `events` | id, title, venueId (FK), eventDate, startTime, eventUrl, description, imageUrl |

### Edge Tables (2)

| Table | Relationship | Key Columns |
|-------|-------------|-------------|
| `event_artists` | Event -> Artist | eventId, artistId (composite PK) |
| `event_sources` | Event -> Source (provenance) | eventId, sourceId (composite PK), sourceEventId, scrapedAt, rawDataJson |

The `event_sources` edge table preserves full provenance -- the original `sourceEventId` and the raw scraped payload as JSON for debugging.

---

## 6. Implemented Source Adapters

### Songkick Adapter

| Property | Value |
|----------|-------|
| Fetch strategy | `scrape` (HTML) |
| Data extraction | LD+JSON (`<script type="application/ld+json">`) via cheerio |
| Raw type | `SongkickRawEvent` (MusicEvent schema) |
| Priority | 5 |
| Target URL | `songkick.com/metro-areas/2846-us-seattle` |
| Status | **Live in production** (~50 events per scrape) |

**How it works**: Fetches the Seattle metro page HTML, extracts all `<script type="application/ld+json">` blocks, parses JSON, filters for `@type: "MusicEvent"`, and maps LD+JSON fields (performer, location.geo, startDate) into `NormalizedEvent`.

### Bandsintown Adapter

| Property | Value |
|----------|-------|
| Fetch strategy | `api` (JSON REST) |
| Auth | API key via query param (`app_id`) |
| Raw type | `BandsintownRawEvent` |
| Priority | 4 |
| Base URL | `rest.bandsintown.com` |
| Status | **Built and tested with fixtures**, needs API key for live |

**How it works**: Queries the Bandsintown API per-artist (`/artists/{name}/events`), aggregates all responses, filters for events with required fields, and maps API fields (lineup, venue.latitude, offers) into `NormalizedEvent`. Handles string lat/lng parsing, empty lineups (falls back to artist name), and missing event URLs (falls back to first available offer URL).

---

## 7. Fuzzy Matching

### Artist Matching

`canonicalizeArtistName()` normalizes artist names for dedup:
- Strips "The" prefix
- Removes parenthetical qualifiers (e.g., "(DJ set)")
- Strips unicode and punctuation
- Levenshtein fuzzy matching for names >= 5 characters

### Venue Matching

`canonicalizeVenueName()` normalizes venue names:
- Strips "The" prefix
- Removes trailing qualifiers (e.g., "- Old Location")
- Fuzzy matching scoped per-city to prevent cross-city false positives

---

## 8. Store Step -- Deduplication & Priority

The store step (`src/steps/store.ts`) implements:

1. **Get-or-create** for venues (matched by slug), artists (matched by slug), and sources (matched by name)
2. **Deduplication**: Events matched by `sourceEventId` (exact) and cross-source title matching at the same venue + date
3. **Source priority**: When a higher-priority source provides data for an already-stored event, the event's fields are updated. Lower-priority sources are linked but don't overwrite.
4. **Provenance**: Every event-to-source link is recorded in `event_sources` with the original `sourceEventId` and `rawDataJson`.

```
Store Result: { created, updated, skipped, linked, errors }
```

---

## 9. GraphQL API

Built with `graphql-yoga` + `@pothos/core` (`src/graphql/`).

**Types**: Event, Venue, Artist, Source

**Capabilities**:
- Query events with date range filtering, by venue, or by artist
- Full relationship traversal (Event -> Venue, Event -> Artists, Venue -> Events, Artist -> Events)
- Served on port 4000 (configurable via `--port`)

---

## 10. Web UI

React + Vite + Tailwind CSS dark theme (`web/`).

**Pages:**
- Events list (date range filtering) + Event detail
- Venues list + Venue detail (with upcoming events)
- Artists list + Artist detail (with upcoming events)

---

## 11. Directory Structure

```
bsky-venue-show-scraper/
├── src/
│   ├── index.ts                          # CLI entry point (run + serve commands)
│   ├── pipeline.ts                       # Orchestrator with artifact persistence
│   ├── serve-local.ts                    # Local dev: scrape → local.db → GraphQL
│   ├── sources/
│   │   ├── types.ts                      # SourceAdapter<TRaw>, FetchConfig, etc.
│   │   ├── registry.ts                   # Default registry factory
│   │   ├── songkick/
│   │   │   ├── adapter.ts                # SourceAdapter<SongkickRawEvent>
│   │   │   ├── types.ts                  # SongkickRawEvent
│   │   │   └── __tests__/
│   │   └── bandsintown/
│   │       ├── adapter.ts                # SourceAdapter<BandsintownRawEvent>
│   │       ├── types.ts                  # BandsintownRawEvent
│   │       └── __tests__/
│   ├── steps/
│   │   ├── store.ts                      # Dedupe + upsert + provenance
│   │   ├── artist-matcher.ts             # Fuzzy artist name matching
│   │   ├── venue-matcher.ts              # Fuzzy venue name matching (per-city)
│   │   └── __tests__/
│   ├── db/
│   │   ├── schema.ts                     # Drizzle table definitions (4 node + 2 edge)
│   │   ├── client.ts                     # Turso/libSQL connection
│   │   ├── migrate.ts                    # Migration runner
│   │   ├── migrations/                   # Auto-generated SQL
│   │   └── __tests__/
│   ├── graphql/
│   │   ├── schema.ts                     # Pothos schema (Event, Venue, Artist, Source)
│   │   └── server.ts                     # graphql-yoga server setup
│   └── utils/
│       ├── logger.ts                     # Pino structured logging
│       ├── config.ts                     # Env → typed AppConfig
│       └── artifacts.ts                  # Pipeline artifact persistence
├── web/
│   └── src/
│       ├── pages/                        # Events, Venues, Artists (list + detail)
│       ├── components/                   # EventCard, etc.
│       ├── graphql.ts                    # GraphQL client
│       └── hooks/                        # Data fetching hooks
├── artifacts/                            # Timestamped pipeline run artifacts
├── package.json
├── tsconfig.json                         # strict: true
├── vitest.config.ts
├── drizzle.config.ts
└── .env.example
```

---

## 12. Test Results -- All Passing

```
 Test Files   8 passed (8)
      Tests   123 passed (123)
   Duration   ~900ms

 TypeScript   strict mode — clean (0 errors)
```

### Test Breakdown

| Layer | Tests | What's Covered |
|-------|-------|----------------|
| **DB Schema** | 11 | CRUD on all 4 node tables, edge FK constraints, composite PKs, upsert behavior |
| **Songkick** | 12 | LD+JSON extraction, field mapping, FetchResult type narrowing, empty HTML, malformed JSON, missing optional fields |
| **Bandsintown** | 12 | JSON parsing, normalization, empty lineup fallback, invalid lat/lng, URL fallback logic, thumb_url fallback |
| **Registry** | 7 | Register/get/getAll/getNames, overwrite on duplicate name, processSource chain, error propagation |
| **Store** | 12 | Event creation, venue/artist reuse, duplicate skipping, provenance tracking, priority-based update vs link, slugify edge cases |
| **Pipeline** | 9 | Multi-source processing, `--source` filtering, error resilience, cross-source dedup, aggregate totals |
| **Artist Matcher** | * | Canonicalization, fuzzy matching, Levenshtein thresholds |
| **Venue Matcher** | * | Canonicalization, per-city scoping, fuzzy matching |
| | **123** | |

---

## 13. CLI Usage

```bash
# Run full pipeline (all registered sources)
npx tsx src/index.ts run

# Run single source
npx tsx src/index.ts run --source songkick

# Start GraphQL server
npx tsx src/index.ts serve
npx tsx src/index.ts serve --port 3000

# Local dev (no Turso credentials needed)
npx tsx src/serve-local.ts     # Scrapes live → local.db → API on :4000
cd web && npm run dev          # UI on :5173
```

---

## 14. What's Next (Possible)

| Feature | Notes |
|---------|-------|
| Bandsintown live integration | Adapter built and tested, needs API key |
| More source adapters | Ticketmaster, venue websites |
| Artist enrichment | Genre, bio, images from MusicBrainz/Spotify |
| Scheduled pipeline runs | Cron for automated daily scrapes |
| Pipeline runs page in web UI | Browse artifact history |
| Search/text filtering in web UI | Full-text search across events |
| Production deployment | |

**Explicitly descoped:** Bluesky posting
