# Seattle Shows — Implementation Guide

## What This Is

A multi-source event scraper for Seattle music venues. Scrapes 20+ venue websites, normalizes events into a shared schema, deduplicates across sources with field-level provenance tracking, and serves the data via GraphQL API + React web UI. Posts updates to Bluesky.

## Architecture

```
┌──────────────────────────────────────────────────────────┐
│                    Source Adapters (20+)                  │
│  Songkick · AXS · El Corazon · Tractor · Highline       │
│  STG · Tixr · Clock-Out · VenuePilot · Chop Suey        │
│  Central Saloon · Royal Room · Dice · Rabbit Box · KEXP  │
└──────────────┬───────────────────────────────────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────┐
│                   6-Phase Pipeline                        │
│  fetch → parse → normalize → artist-match →              │
│  venue-match → store                                     │
│                                                          │
│  • Phase-level artifacts for resumability                 │
│  • Retries with exponential backoff                      │
│  • Inter-source rate limiting                            │
│  • Source error isolation (one failure ≠ pipeline crash)  │
└──────────────┬───────────────────────────────────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────┐
│              SQLite (libsql) via Drizzle ORM             │
│                                                          │
│  Tables: events, venues, artists, sources,               │
│          event_artists, event_sources,                   │
│          event_field_provenance, bsky_posts,             │
│          pipeline_runs, source_runs                      │
│                                                          │
│  Local: file:local.db                                    │
│  Prod:  libsql://seattle-shows-nspilman.turso.io         │
└──────────────┬───────────────────────────────────────────┘
               │
        ┌──────┴──────┐
        ▼             ▼
┌──────────────┐ ┌──────────────┐
│  GraphQL API │ │  Bluesky Bot │
│  (yoga +     │ │  (AT Proto)  │
│   Pothos)    │ │              │
│  port 4000   │ │  Diff engine │
│              │ │  → formatter │
│  Analytics   │ │  → post      │
│  queries     │ │              │
└──────┬───────┘ └──────────────┘
       │
       ▼
┌──────────────┐
│   React SPA  │
│   (Vite +    │
│   Tailwind)  │
│   port 5173  │
│              │
│  Events      │
│  Venues      │
│  Artists     │
│  Analytics   │
│  Search      │
└──────────────┘
```

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Node.js + TypeScript (tsx) |
| Database | SQLite via libsql + Drizzle ORM |
| Hosted DB | Turso (libsql edge, Oregon region) |
| Scraping | Cheerio (HTML), axios (HTTP), custom fetch helpers |
| API | graphql-yoga + @pothos/core + SimpleObjects plugin |
| Frontend | React 19 + Vite + Tailwind CSS 4 + react-router-dom |
| Charts | Recharts |
| Bluesky | @atproto/api |
| Logging | Pino + pino-pretty (dev) |
| Telemetry | OpenTelemetry → Grafana (Tempo/Mimir/Loki) |
| Testing | Vitest (637+ tests) |

---

## Source Adapters

Each adapter implements `SourceAdapter<TRaw>`:

```typescript
interface SourceAdapter<TRaw> {
  name: string;
  priority: number;          // Higher = more trusted
  fetchConfig: FetchConfig;
  fetch(): Promise<FetchResult>;
  parse(raw: FetchResult): TRaw[];
  normalize(events: TRaw[]): NormalizedEvent[];
}
```

### Active Adapters

| Adapter | Platform | Venues | Priority |
|---------|----------|--------|----------|
| songkick | HTML scrape (LD+JSON) | All Seattle metro | 3 |
| axs-venue (showbox) | HTML scrape | Showbox, Showbox SoDo, etc. | 7 |
| axs-venue (neumos) | HTML scrape | Neumos, Barboza | 7 |
| el-corazon | HTML scrape | El Corazon, Funhouse | 7 |
| tractor-tavern | HTML scrape | Tractor Tavern | 7 |
| highline | HTML + LD+JSON | Highline Bar | 7 |
| stg-presents | HTML scrape (MEC) | Paramount, Moore, Neptune | 7 |
| tixr (nectar) | JSON API (token from site) | Nectar Lounge | 8 |
| tixr (hidden-hall) | JSON API (token from site) | Hidden Hall | 8 |
| clock-out-lounge | HTML scrape (LD+JSON) | Clock-Out Lounge | 7 |
| venuepilot (conor-byrne) | GraphQL API | Conor Byrne | 8 |
| venuepilot (baba-yaga) | GraphQL API | Baba Yaga | 8 |
| chop-suey | HTML scrape (TicketWeb) | Chop Suey | 7 |
| central-saloon | HTML scrape (MEC LD+JSON) | Central Saloon | 7 |
| royal-room | HTML scrape (wp-event-manager) | The Royal Room | 7 |
| dice (sunset-tavern) | JSON API (key from widget) | Sunset Tavern | 8 |
| dice (vera-project) | JSON API (key from widget) | Vera Project, Black Lodge | 8 |
| rabbit-box | JSON API (Squarespace) | Rabbit Box Theatre | 7 |
| kexp | HTML scrape | KEXP | 6 |

### API-Based (need keys)

| Adapter | Requirement | Venues |
|---------|------------|--------|
| ticketmaster | Free API key from developer.ticketmaster.com | Crocodile, Tractor Tavern |
| bandsintown | App ID from bandsintown.com | Any on platform |

---

## Database Schema

### Core Tables

```
events
  id, title, venue_id, event_date, start_time,
  event_url, description, image_url,
  first_seen_at, last_seen_at, status,
  created_at, updated_at

venues
  id, name, slug, address, city, latitude, longitude

artists
  id, name, slug, image_url

sources
  id, name, priority, base_url
```

### Edge Tables

```
event_artists        (event_id, artist_id)        — M:N
event_sources        (event_id, source_id)        — M:N + source_event_id, raw_data_json
event_field_provenance  (event_id, source_id, field_name, value, is_winner)
```

### Tracking Tables

```
pipeline_runs   — run history with duration, counts, errors
source_runs     — per-source timing breakdown (fetch/parse/normalize/etc.)
bsky_posts      — what's been posted to Bluesky (dedup)
```

### Event Lifecycle

```
Status: active → cancelled/removed

first_seen_at: Set once when event is first ingested
last_seen_at:  Updated every pipeline run when event is still listed
status:        "active" while seen, "removed" when missing for 48+ hours
```

---

## Pipeline

### Running

```bash
# Full pipeline (all sources)
npx tsx src/run-live.ts

# Single source
npx tsx src/run-live.ts --source kexp

# Resume from phase
npx tsx src/run-live.ts --from-phase artist-match

# Start GraphQL server (serves existing data)
npx tsx src/serve-local.ts

# Start with fresh scrape
npx tsx src/serve-local.ts --scrape
```

### Phase Details

1. **fetch** — HTTP GET with retries (3x exponential backoff), 30s timeout, User-Agent
2. **parse** — Source-specific: Cheerio HTML, LD+JSON, or JSON API response
3. **normalize** — Map to `NormalizedEvent` schema (title, date, venue, artists, URLs)
4. **artist-match** — Levenshtein fuzzy matching, canonicalization (case, "The" prefix, unicode)
5. **venue-match** — Fuzzy match scoped per-city, canonicalization
6. **store** — Upsert with dedup (venue+date+title similarity), field-level provenance

### Dedup Strategy

Events are matched on: **same venue + same date + similar title**

Title matching strips:
- `" @ Venue Name"` suffixes (Songkick)
- `"An Evening With"` prefixes
- Case differences
- Headliner prefix matching ("Drug Church" matches "Drug Church x White Reaper")

When multiple sources report the same event, higher-priority source wins for field values. All contributions tracked in `event_field_provenance`.

### Error Handling

- Each source wrapped in try/catch — one failure doesn't crash the pipeline
- 3s inter-source delay when consecutive sources hit the same hostname
- Tixr adapter has 2 retries with exponential backoff
- Zero-event warning logged when a source returns nothing
- All results persisted to `pipeline_runs` + `source_runs` tables

---

## Bluesky Bot

### Architecture

```
Pipeline run → computeDiff(db) → generatePosts(diff) → post to Bluesky
```

### Diff Engine (`src/bsky/diff.ts`)

| Function | What it finds | Trigger |
|----------|--------------|---------|
| `findNewlyAnnounced()` | Events with `first_seen_at` in last 2 hours, not yet posted | New show on any source |
| `findTodaysShows()` | Events with `event_date = today`, one digest per day | Daily morning run |
| `findPotentiallyCancelled()` | Future events with `last_seen_at` > 48 hours stale | Event disappeared from source |

### Post Formats

**New show** (per-event):
```
🎸 Just announced: Jeff Tweedy
📍 KEXP Studio — Wed, Apr 2
🕐 12:00 PM

kexp.org/events/kexp-events/jeff-tweedy-2026
```

**Tonight digest** (daily, auto-splits if >300 chars):
```
🎵 Tonight in Seattle (22 shows)

• Ratboys @ KEXP Studio (3:00 PM)
• Souled American @ Tractor Tavern (8:00 PM)
• DJ Shadow @ The Showbox (9:00 PM)
```

**Cancellation** (per-event):
```
❌ Appears cancelled: Drug Church @ Neumos
Was scheduled for Sat, Apr 5

This show is no longer listed by the venue.
```

### Running

```bash
# Preview posts (dry run)
npx tsx src/run-post.ts

# Actually post to Bluesky
npx tsx src/run-post.ts --live

# Only specific post types
npx tsx src/run-post.ts --type today
npx tsx src/run-post.ts --type new
npx tsx src/run-post.ts --type cancel
```

### Dedup

All posts tracked in `bsky_posts` table:
- `new_show` posts: one per event ID, never repeated
- `todays_shows` posts: one per day
- `cancellation` posts: one per event ID

---

## Web UI

### Pages

| Route | Description |
|-------|-------------|
| `/` | Events list (upcoming by default, past tab) |
| `/events/:id` | Event detail with provenance panel |
| `/venues` | Venue grid with sort (by events / A-Z) |
| `/venues/:slug` | Venue detail + events |
| `/artists` | Artist grid with sort |
| `/artists/:slug` | Artist detail + events |
| `/search` | Full-page search |
| `/analytics/health` | Pipeline run history, phase timing |
| `/analytics/quality` | Field completeness, source heatmap |
| `/analytics/content` | Venue/artist/timeline stats |
| `/analytics/sources` | Source overlap, provenance wins |
| `/analytics/issues` | Source health, near-duplicates |

### Key Features

- **Upcoming/Past toggle** — defaults to upcoming (today forward)
- **Today/Tomorrow badges** — highlighted event cards
- **Sort controls** — venues and artists sortable by count or alphabetical
- **Live search** — 200ms debounce autocomplete in navbar
- **Provenance panel** — expandable per-event showing which source provided each field
- **Analytics dashboard** — 5 tabs with recharts visualizations

---

## Environment Variables

```bash
# Required for production
TURSO_DATABASE_URL=libsql://seattle-shows-nspilman.aws-us-west-2.turso.io
TURSO_AUTH_TOKEN=<token>

# Bluesky bot
BSKY_HANDLE=seattleshows.bsky.social
BSKY_PASSWORD=<app-password>

# Optional APIs
TICKETMASTER_API_KEY=<free-key>
BANDSINTOWN_APP_ID=<app-id>

# Observability
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod-us-central-0.grafana.net/otlp
OTEL_EXPORTER_OTLP_HEADERS=Authorization=Basic <base64>
OTEL_SERVICE_NAME=seattle-shows

# Logging
LOG_LEVEL=info
LOG_FILE=true         # Persist to logs/venue-scraper.log
LOG_DIR=./logs
```

---

## Development

### Setup

```bash
npm install
cp .env.example .env  # Fill in values

# Start backend (GraphQL server on :4000)
npx tsx src/serve-local.ts

# Start frontend (Vite dev server on :5173)
cd web && npm run dev

# Run pipeline
npx tsx src/run-live.ts

# Run tests
npx vitest run          # All 637+ tests
npx vitest run src/sources/kexp  # Single adapter
```

### Adding a New Adapter

1. Create `src/sources/{name}/types.ts` — raw event interface
2. Create `src/sources/{name}/adapter.ts` — implements `SourceAdapter<TRaw>`
3. Create `src/sources/{name}/__tests__/adapter.test.ts` — comprehensive tests
4. Register in `src/sources/registry.ts`
5. Run `npx vitest run src/sources/{name}` to verify

### Adapter Patterns by Platform

| Pattern | Use for | Example |
|---------|---------|---------|
| HTML + Cheerio | Server-rendered HTML | el-corazon, tractor-tavern |
| LD+JSON | Sites with schema.org Event data | clock-out-lounge, central-saloon |
| Squarespace JSON | `?format=json` endpoint | rabbit-box |
| VenuePilot GraphQL | `venuepilot.co/graphql` | conor-byrne, baba-yaga |
| Dice Partners API | `partners-endpoint.dice.fm` | sunset-tavern, vera-project |
| Tixr API | Token extracted from venue site | nectar-lounge |
| WordPress MEC | `.mec-event-article` selectors | stg-presents |
| AXS | `.entry` card selectors | showbox, neumos |

---

## Production Deployment

### Current State

- **Database**: Turso (Oregon), migrations applied
- **Pipeline**: Runs locally via `npx tsx src/run-live.ts`
- **API**: graphql-yoga on port 4000
- **Frontend**: Vite dev server on port 5173
- **Bluesky**: Built and tested (dry run), needs account credentials

### Deployment Plan

1. **Scheduled pipeline** — GitHub Actions cron (2x daily)
   - Run pipeline against Turso
   - Run Bluesky poster
   - Trigger static site rebuild

2. **Static site** — Astro SSG on Cloudflare Pages
   - Pulls from Turso at build time
   - Rebuilt after each pipeline run via webhook

3. **Monitoring** — OpenTelemetry → Grafana Cloud
   - Pipeline traces and metrics
   - Source health alerts (zero-event detection)

---

## File Structure

```
src/
├── bsky/
│   ├── client.ts          # AT Protocol client + post tracking
│   ├── diff.ts            # Event diff engine (new/cancelled/today)
│   └── formatter.ts       # Post text formatters (300 char limit)
├── db/
│   ├── client.ts          # Drizzle + libsql connection factory
│   └── schema.ts          # All table definitions + relations
├── graphql/
│   ├── server.ts          # yoga server + request logging
│   ├── schema.ts          # Pothos type definitions + queries
│   └── analytics-schema.ts # Analytics queries (raw SQL aggregations)
├── sources/
│   ├── types.ts           # SourceAdapter interface, NormalizedEvent
│   ├── registry.ts        # Source registration
│   ├── fetch-helpers.ts   # fetchHtml, fetchJson, fetchHtmlMultiple
│   ├── songkick/          # ...one dir per adapter
│   ├── axs-venue/
│   ├── el-corazon/
│   ├── tractor-tavern/
│   ├── highline/
│   ├── stg-presents/
│   ├── tixr/
│   ├── clock-out-lounge/
│   ├── venuepilot/
│   ├── chop-suey/
│   ├── central-saloon/
│   ├── royal-room/
│   ├── dice/
│   ├── rabbit-box/
│   ├── kexp/
│   ├── ticketmaster/
│   └── bandsintown/
├── steps/
│   ├── store.ts           # Upsert + dedup + provenance
│   ├── artist-matcher.ts  # Fuzzy artist matching
│   └── venue-matcher.ts   # Fuzzy venue matching
├── utils/
│   ├── logger.ts          # Pino structured logging
│   └── telemetry.ts       # OpenTelemetry SDK
├── pipeline.ts            # Core pipeline orchestrator
├── run-live.ts            # CLI: run pipeline
├── run-post.ts            # CLI: Bluesky posting
├── serve-local.ts         # CLI: start GraphQL server
└── index.ts               # CLI: main entrypoint

web/
├── src/
│   ├── App.tsx            # Router + layout
│   ├── graphql.ts         # All GQL queries
│   ├── hooks/useQuery.ts  # Data fetching hook
│   ├── components/
│   │   ├── EventCard.tsx
│   │   └── SearchBar.tsx
│   └── pages/
│       ├── EventsPage.tsx
│       ├── EventDetailPage.tsx
│       ├── VenuesPage.tsx
│       ├── VenueDetailPage.tsx
│       ├── ArtistsPage.tsx
│       ├── ArtistDetailPage.tsx
│       ├── SearchPage.tsx
│       └── analytics/
│           ├── AnalyticsLayout.tsx
│           ├── HealthPage.tsx
│           ├── QualityPage.tsx
│           ├── ContentPage.tsx
│           ├── SourcesPage.tsx
│           └── IssuesPage.tsx
└── index.html
```
