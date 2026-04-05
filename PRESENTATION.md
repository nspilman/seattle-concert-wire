# bsky-venue-show-scraper — Architecture & Implementation

---

## What It Does

A full-stack system for scraping live music events from aggregator sites, normalizing them into a unified schema, deduplicating across sources with fuzzy matching, storing everything in a Turso (libSQL) database with full provenance tracking, and serving the data via a GraphQL API with a React web UI.

**Current sources:** Songkick (HTML scraping, live in production) + Bandsintown (JSON API, built and tested with fixtures)

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js + TypeScript (strict mode) |
| Database | Turso (libSQL) via `@libsql/client` + `drizzle-orm` |
| HTTP | `axios` + `cheerio` (HTML parsing) |
| GraphQL | `graphql-yoga` + `@pothos/core` |
| Web UI | React + Vite + Tailwind CSS + `react-router-dom` |
| CLI | `commander` |
| Logging | `pino` (structured JSON) |
| Testing | `vitest` (123 tests) |

---

## Pipeline — Step by Step with Artifacts

Each pipeline run produces timestamped artifacts in the `artifacts/` directory:
`01-fetch.{html|json}`, `02-parsed.json`, `03-normalized.json`, `04-store-result.json`, `05-artist-matching.json`, `06-venue-matching.json`, `pipeline-summary.json`

### Step 1: FETCH — Raw data from sources

Each adapter hits its source and returns a `FetchResult` — a discriminated union of `{ kind: "html" }` or `{ kind: "json" }`.

**Songkick** scrapes an HTML page containing embedded LD+JSON:

```
kind: "html"
url:  "https://www.songkick.com/metro-areas/2846-us-seattle"
body: "<!DOCTYPE html>
<html>
<head>
  <title>Seattle concerts and events | Songkick</title>
  <script type="application/ld+json">
  [
    {
      "@type": "MusicEvent",
      "name": "Fleet Foxes at The Crocodile",
      "startDate": "2026-04-15T20:00:00-07:00",
      ..."

(1966 chars total)
```

**Bandsintown** gets JSON from a REST API:

```
kind: "json"
url:  "https://rest.bandsintown.com/artists/Fleet%20Foxes/events"
data: Array of 3 events

First event (raw JSON):
{
  "id": "101234567",
  "title": "Fleet Foxes",
  "datetime": "2026-04-20T19:30:00",
  "venue": {
    "name": "The Showbox",
    "city": "Seattle",
    "region": "WA",
    "country": "United States",
    "latitude": "47.6082",
    "longitude": "-122.3401"
  },
  "lineup": ["Fleet Foxes", "Grizzly Bear"],
  "offers": [{ "type": "Tickets", "url": "https://bandsintown.com/tickets/101234567", "status": "available" }]
}
```

---

### Step 2: PARSE — Extract source-specific typed objects

Each adapter's `parse()` method extracts its own strongly-typed `TRaw` objects. Songkick uses cheerio to find LD+JSON `<script>` blocks and filters for `MusicEvent` types. Bandsintown validates required fields (`id`, `datetime`, `venue.name`).

---

### Step 3: NORMALIZE — Map to universal `NormalizedEvent` schema

This is the **type erasure boundary**. Each adapter's source-specific `TRaw` gets mapped to the same `NormalizedEvent` shape. After this step, the pipeline doesn't know or care where the data came from.

---

### Step 4: ARTIST & VENUE MATCHING — Fuzzy deduplication

Before storing, the pipeline resolves artists and venues to canonical entries:

**Artist matching** (`canonicalizeArtistName()`):
- Strips "The" prefix, parenthetical qualifiers, unicode, punctuation
- Levenshtein fuzzy matching for names >= 5 characters

**Venue matching** (`canonicalizeVenueName()`):
- Strips "The" prefix, trailing qualifiers like "- Old Location"
- Fuzzy matching scoped per-city

---

### Step 5: STORE — Dedupe + upsert into SQLite

The store step writes `NormalizedEvent[]` into the database, handling venue/artist get-or-create, dedup, and provenance tracking.

---

## Pipeline Architecture

```
┌─────────────────────────────────────────────────────────┐
│  SourceRegistry (hot-swappable)                          │
│                                                          │
│  ┌─────────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │  Songkick   │  │ Bandsintown  │  │  Future...    │  │
│  │  Adapter    │  │  Adapter     │  │  Adapter      │  │
│  └──────┬──────┘  └──────┬───────┘  └──────┬────────┘  │
│     fetch()          fetch()           fetch()          │
│     parse()          parse()           parse()          │
│     normalize()      normalize()       normalize()      │
└─────────┬────────────────┬─────────────────┬────────────┘
          │                │                 │
          ▼                ▼                 ▼
     NormalizedEvent[] ─── merged ──► Artist Match
                                      Venue Match
                                          │
                                          ▼
                                     Store Step
                                     (dedupe + upsert)
                                          │
                                          ▼
                                     Turso SQLite
                                          │
                                          ▼
                                     GraphQL API
                                     (graphql-yoga)
                                          │
                                          ▼
                                     React Web UI
```

Each source adapter is **generic over its own raw event type** (`SourceAdapter<TRaw>`). Type safety is maintained within the adapter, and types are erased at the `normalize()` boundary into the universal `NormalizedEvent`.

---

## Core Type System

### Discriminated Fetch Strategies

Sources have fundamentally different fetch mechanisms, modeled as a discriminated union:

```typescript
type FetchConfig =
  | { kind: "api"; baseUrl: string; auth: ApiAuth; ... }
  | { kind: "scrape"; url: string; selectors: Record<string, string>; ... }

type ApiAuth =
  | { kind: "apiKey"; key: string; paramName: string; in: "query" | "header" }
  | { kind: "bearer"; token: string }
  | { kind: "none" }
```

### The Source Adapter Interface

```typescript
interface SourceAdapter<TRaw> {
  readonly name: string;
  readonly priority: number;
  readonly fetchConfig: FetchConfig;

  fetch(): Promise<FetchResult>;       // Raw HTTP call
  parse(raw: FetchResult): TRaw[];     // Source-specific extraction
  normalize(events: TRaw[]): NormalizedEvent[];  // Type erasure boundary
}
```

Adding a new source = one new folder in `src/sources/`. Zero pipeline code changes.

---

## Database Schema (Graph Data Model)

Four node tables + two edge tables:

```
  ┌──────────┐     SCRAPED_FROM     ┌──────────┐
  │  Event   │ ──────────────────── │  Source   │
  └──────────┘                      └──────────┘
       │  │
       │  │ HOSTED_AT (FK)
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

---

## Deduplication Strategy

The store step uses a two-tier dedup:

1. **Exact source match**: If the same `sourceEventId` from the same `sourceId` already exists -> **skip** (already ingested this exact record)
2. **Cross-source match**: If an event at the same venue + date has the same title (case-insensitive) -> **link provenance** and optionally **update** if the new source has higher priority

This correctly handles:
- Same event reported by multiple sources -> merged with provenance from both
- Multiple shows at the same venue on the same day -> kept as separate events
- Re-running the pipeline -> idempotent (skips already-ingested records)

### Store Result Metrics

| Metric | Meaning |
|--------|---------|
| `created` | New event inserted |
| `updated` | Existing event's data updated by higher-priority source |
| `linked` | Existing event gained a new source provenance record (data unchanged) |
| `skipped` | Already ingested this exact sourceEventId -- no action |
| `errors` | Failed to process (logged, pipeline continues) |

---

## GraphQL API

Built with `graphql-yoga` + `@pothos/core`. Exposes Event, Venue, Artist, and Source types with full relationship traversal.

**Capabilities:**
- Query events with date range filtering, by venue, or by artist
- Navigate relationships: Event -> Venue, Event -> Artists, Venue -> Events, Artist -> Events
- Served on port 4000 (configurable)

---

## Web UI

React + Vite + Tailwind CSS dark theme with `react-router-dom`.

**Pages:**
- **Events** — List view with date range filtering, links to event detail
- **Event detail** — Full event info with venue and artist links
- **Venues** — List view, links to venue detail with upcoming events
- **Artists** — List view, links to artist detail with upcoming events

---

## How to Run

```bash
# Install dependencies
npm install
cd web && npm install && cd ..

# Run pipeline (needs Turso credentials in .env)
npx tsx src/index.ts run

# Run pipeline for a single source
npx tsx src/index.ts run --source songkick

# Start GraphQL server (needs Turso credentials)
npx tsx src/index.ts serve

# Local dev (no credentials needed — scrapes live Songkick into local.db)
npx tsx src/serve-local.ts     # Terminal 1: API on :4000
cd web && npm run dev          # Terminal 2: UI on :5173

# Run tests
npm test
```

---

## Test Results

```
 Test Files  8 passed (8)
      Tests  123 passed (123)
   Duration  ~900ms

 TypeScript  strict mode — clean (0 errors)
```

### Test Coverage by Layer

| Layer | What's Tested | Tests |
|-------|--------------|-------|
| **DB Schema** | CRUD on all 4 node tables, edge FK constraints, composite PKs, upsert behavior | 11 |
| **Songkick Adapter** | LD+JSON parsing from HTML fixtures, normalization, missing fields, malformed JSON, wrong FetchResult kind | 12 |
| **Bandsintown Adapter** | JSON parsing, normalization, empty lineup fallback, invalid lat/lng, offer URL fallback, missing fields | 12 |
| **Source Registry** | Register/get/getAll/getNames, overwrite on duplicate name, processSource chain, error propagation | 7 |
| **Store Step** | Create, skip (same sourceId), multi-event same venue+date, artist/venue get-or-create, provenance tracking, priority-based update vs link, slugify edge cases | 12 |
| **Pipeline** | Multi-source processing, `--source` filtering, error isolation, cross-source dedup with title matching, distinct events at same venue+date, aggregate totals | 9 |
| **Artist Matcher** | Canonicalization, fuzzy matching, Levenshtein thresholds | * |
| **Venue Matcher** | Canonicalization, per-city scoping, fuzzy matching | * |
| | **Total** | **123** |

---

## Directory Structure

```
bsky-venue-show-scraper/
├── src/
│   ├── index.ts                          # CLI (commander): run + serve commands
│   ├── pipeline.ts                       # Orchestrator with artifact persistence
│   ├── serve-local.ts                    # Local dev: scrape → local.db → GraphQL
│   ├── sources/
│   │   ├── types.ts                      # SourceAdapter<TRaw>, FetchConfig, NormalizedEvent
│   │   ├── registry.ts                   # Default registry factory
│   │   ├── songkick/
│   │   │   ├── adapter.ts                # SourceAdapter<SongkickRawEvent>
│   │   │   └── types.ts                  # SongkickRawEvent (LD+JSON schema)
│   │   └── bandsintown/
│   │       ├── adapter.ts                # SourceAdapter<BandsintownRawEvent>
│   │       └── types.ts                  # BandsintownRawEvent (API schema)
│   ├── steps/
│   │   ├── store.ts                      # Dedupe + upsert + provenance
│   │   ├── artist-matcher.ts             # Fuzzy artist name matching
│   │   └── venue-matcher.ts              # Fuzzy venue name matching (per-city)
│   ├── db/
│   │   ├── schema.ts                     # Drizzle table definitions (4 node + 2 edge)
│   │   ├── client.ts                     # Turso/libSQL connection
│   │   ├── migrate.ts                    # Migration runner
│   │   └── migrations/                   # Auto-generated SQL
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

## What's Next (Possible)

- **Bandsintown live integration** — adapter built and tested, needs API key to run live
- **More source adapters** — Ticketmaster, direct venue website crawlers
- **Artist enrichment** — genre, bio, images from MusicBrainz/Spotify
- **Scheduled pipeline runs** — cron for automated daily scrapes
- **Pipeline runs page in web UI** — browse artifact history
- **Search/text filtering** in web UI
- **Production deployment**

**Explicitly descoped:** Bluesky posting
