# Seattle Venue Event Scraper — Progress Log

## What This Is
A Node.js pipeline that scrapes Seattle music venue websites, normalizes events into a shared schema, deduplicates across sources with field-level provenance tracking, and serves it all via a GraphQL API + React web UI.

## Architecture

```
Sources (fetch) → Parse → Normalize → Artist Match → Venue Match → Store (SQLite)
                                                                        ↓
                                                              GraphQL API (yoga)
                                                                        ↓
                                                              React Web UI (Vite)
```

### Pipeline Phases (idempotent, resumable via `--from-phase`)
| # | Phase | Description |
|---|-------|-------------|
| 1 | `fetch` | HTTP GET from source (HTML scrape or JSON API) |
| 2 | `parse` | Extract source-specific raw events |
| 3 | `normalize` | Map to universal `NormalizedEvent` schema |
| 4 | `artist-match` | Fuzzy deduplicate artist names (Levenshtein) |
| 5 | `venue-match` | Fuzzy deduplicate venue names (scoped per-city) |
| 6 | `store` | Upsert into SQLite with field-level provenance |

Each phase saves artifacts to `artifacts/<run-id>/<source>/` and can be replayed from any phase forward.

### Database (SQLite via Drizzle ORM)
Tables: `sources`, `venues`, `artists`, `events`, `event_artists`, `event_sources`, `event_field_provenance`

### Stack
- **Runtime**: Node.js + TypeScript
- **DB**: SQLite (libsql) + Drizzle ORM
- **Scraping**: Cheerio (HTML parsing), node-fetch
- **API**: graphql-yoga + @pothos/core
- **Web**: React + Vite + Tailwind CSS + react-router-dom
- **Testing**: Vitest (384 tests across 16 files)
- **Logging**: Pino (structured JSON)

---

## Source Adapters

| Source | Type | Venues Covered | Status | Tests |
|--------|------|---------------|--------|-------|
| **Songkick** | HTML scrape (LD+JSON) | All Seattle metro venues on Songkick | ✅ Working | ✅ |
| **AXS Venue** (Showbox) | HTML scrape (Cheerio) | The Showbox, Showbox SoDo, Crystal Ballroom, Substation, WAMU | ✅ Working | ✅ |
| **AXS Venue** (Neumos) | HTML scrape (Cheerio) | Neumos, Barboza | ✅ Working | ✅ |
| **El Corazon** | HTML scrape (Cheerio) | El Corazon, Funhouse | ✅ Working (34 tests) | ✅ |
| **Tractor Tavern** | HTML scrape (Cheerio) | Tractor Tavern | ✅ Working (36 tests) | ✅ |
| **Highline** | HTML scrape (LD+JSON + calendar grid) | Highline Bar | ✅ Working (31 tests) | ✅ |
| **STG Presents** | HTML scrape (MEC plugin) | Paramount Theatre, Moore Theatre, Neptune Theatre | ✅ Working (40 tests) | ✅ |
| **Nectar Lounge** | HTML scrape (sg-events widget) | Nectar Lounge, Hidden Hall | ✅ Working (51 tests) | ✅ |
| **Clock-Out Lounge** | HTML scrape (LD+JSON) | Clock-Out Lounge | ✅ Working (27 tests) | ✅ |
| **Conor Byrne** | JSON API (VenuePilot GraphQL) | Conor Byrne Cooperative | ✅ Working (29 tests) | ✅ |
| **Chop Suey** | HTML scrape (TicketWeb plugin) | Chop Suey | ✅ Working (39 tests) | ✅ |
| **Central Saloon** | HTML scrape (MEC LD+JSON) | Central Saloon | ✅ Working (27 tests) | ✅ |
| **The Royal Room** | HTML scrape (wp-event-manager) | The Royal Room | ✅ Working (37 tests) | ✅ |
| **Dice** (Sunset Tavern) | JSON API (Dice Partners v2) | The Sunset Tavern | ✅ Working (27 tests) | ✅ |
| **Dice** (Vera Project) | JSON API (Dice Partners v2) | The Vera Project, The Black Lodge | ✅ Working (27 tests) | ✅ |
| **Bandsintown** | JSON API | Any venue on platform | ⏳ Built, needs app ID | ✅ |
| **Ticketmaster** | JSON API (Discovery v2) | Crocodile, Tractor Tavern | ⏳ Built, needs API key | ✅ |

### Latest pipeline run (6 sources, 2026-03-22):
- **261 unique events**, 30 venues, 418 artists
- 10 events with multi-source provenance (same event from 2+ sources)
- 11 updated (field merge from higher-priority source)

---

## Session Log

### Session 1 — Foundation
- Set up TypeScript project with Drizzle ORM + SQLite
- Built `SourceAdapter<TRaw>` generic interface with discriminated unions for fetch config/result
- Implemented Songkick adapter (HTML scrape with LD+JSON parsing)
- Implemented Bandsintown adapter (JSON API)
- Built 6-phase pipeline: fetch → parse → normalize → artist-match → venue-match → store
- Created artifact system for phase-level persistence
- Wrote store step with event upsert logic

### Session 2 — Matching & UI
- **Artist fuzzy matching**: `canonicalizeArtistName()` + Levenshtein distance in `src/steps/artist-matcher.ts`
- **Venue fuzzy matching**: `canonicalizeVenueName()` scoped per-city in `src/steps/venue-matcher.ts`
- **GraphQL API**: graphql-yoga + Pothos with manual resolvers (events, venues, artists, sources — all filterable)
- **Web UI**: Full React SPA with dark theme
  - Events list with date range filters
  - Event detail with venue, artists, description, source links
  - Venue grid → venue detail with event list
  - Artist grid → artist detail with event list
- Added Drizzle ORM relations (metadata-only, no migration)

### Session 3 — More Sources + Provenance
- **Researched Seattle venue platforms**: identified AEG/AXS (scrape) and Ticketmaster (API) patterns
- **Shared fetch helpers**: `fetchHtml()`, `fetchJson()`, `fetchHtmlMultiple()` in `src/sources/fetch-helpers.ts`
- **AXS venue adapter**: configurable scraper covering Showbox + Neumos venue families
- **Ticketmaster adapter**: Discovery API v2 with venue ID filtering
- **Phase-level idempotency**: `--from-phase` flag to resume pipeline from any phase
- **Field-level provenance**: `event_field_provenance` table tracking which source provided which field value, with winner/loser tracking
- **Provenance UI**: expandable panel on event detail page showing per-field source attribution

### Session 4 (current) — Source Expansion + Quality
- **El Corazon adapter**: HTML scrape of calendar page, covers El Corazon + Funhouse (34 tests)
- **Tractor Tavern adapter**: HTML scrape of TicketWeb calendar, artist parsing with w/ & comma splits (36 tests)
- **Highline adapter**: Hybrid LD+JSON + HTML calendar grid date scraping (31 tests)
- **Wired all 3 new adapters** into registry + serve-local.ts
- **Full pipeline run**: 261 events from 6 sources
- **Identified bugs**:
  - Tractor Tavern `parseArtists` splits on ` with ` → "An Evening with Souled American" becomes artist "An Evening" (needs fix)
  - Event dedup misses: same event at same venue+date but different titles across sources (9 near-misses found). Songkick appends `" @ Venue Name"` to titles.
  - Hard Maybe duplicate: exists as 2 separate events from songkick vs tractor-tavern

---

### Session 5 — Observability
- **pino-pretty** for dev mode (colorized, timestamps, component labels)
- **`runId`** threaded through every log line via child logger — correlate entire pipeline runs
- **Per-phase timing** — `durationMs` on fetch, parse, normalize, artist-match, venue-match, store
- **Per-source timing** — total duration + `phaseTimings` breakdown object
- **Pipeline-level timing** — total `durationMs` and `runId` on summary
- **HTTP fetch observability** — status code, response bytes, duration on every fetch
- **GraphQL request logging** — duration + method via yoga plugin
- **Eliminated all `console.log`** — `serve-local.ts`, `run-live.ts`, `run-integration.ts`, `index.ts`, `graphql/server.ts` all use structured pino
- **Error stacks** — `{ err }` pattern gives pino full stack serialization
- **`logger.fatal`** on crash in entrypoints with `process.exit(1)`
- `PipelineResult` now includes `runId`, `durationMs`, per-source `durationMs` and `phaseTimings`

---

### Session 6 — Source Expansion Round 2
- **STG Presents adapter**: WordPress MEC plugin scraper covering Paramount, Moore, Neptune theatres (40 tests)
- **Nectar Lounge adapter**: Custom `.sg-events` widget scraper covering Nectar Lounge + Hidden Hall (51 tests)
- **Clock-Out Lounge adapter**: LD+JSON `@type: Event` parser for Clock-Out Lounge (27 tests)
- **All 3 adapters built in parallel** via agent worktrees, wired into registry
- **Created `VENUES.md`**: Comprehensive venue target doc with platform analysis, scrapeability assessment, and research queue
- **Test count**: 384 tests across 16 files (up from 266/13)

---

### Session 7 (current) — Source Expansion Round 3 + Venue Research
- **Venue research**: Parallelized investigation of 8 venues/platforms
  - ✅ Scrapeable: Chop Suey (WordPress+TicketWeb), Central Saloon (MEC LD+JSON), The Royal Room (wp-event-manager)
  - ✅ API reverse-engineered: Dice.fm (Sunset Tavern, Vera Project) — extracted API keys from widget configs
  - ✅ Already solved: The Crocodile (Ticketmaster adapter, just needs API key)
  - ❌ Closed: Lo-Fi Performance Gallery (permanently closed), Columbia City Theater (closed, domain hijacked)
  - ⚠️ Wix JS-only: Slim's Last Chance (could scrape via do206.com aggregator)
- **Chop Suey adapter**: WordPress TicketWeb plugin scraper with popup dialog parsing for rich data (39 tests)
- **Central Saloon adapter**: MEC LD+JSON parser, same pattern as Clock-Out Lounge (27 tests)
- **The Royal Room adapter**: wp-event-manager HTML scraper with date/time text parsing (37 tests)
- **Dice adapter**: Configurable JSON API adapter covering Sunset Tavern + Vera Project (27 tests)
- **All 4 adapters built in parallel** via agent worktrees, wired into registry
- **Updated `VENUES.md`**: Complete venue status doc — active, ready-to-build, closed, and future targets
- **Test count**: 514 tests across 20 files (up from 384/16)

---

## Known Issues / Tech Debt

| Issue | Severity | Details |
|-------|----------|---------|
| ~~"An Evening" artist bug~~ | ~~Medium~~ | ✅ Fixed — `cleanArtistName()` strips prefix before splitting |
| ~~Title-based dedup too strict~~ | ~~Medium~~ | ✅ Fixed — dedup now matches on venue+date+headliner |
| ~~`console.log` mixed with pino~~ | ~~Low~~ | ✅ Fixed — all structured pino now |
| ~~No pipeline run IDs~~ | ~~Low~~ | ✅ Fixed — `runId` on every log line |
| ~~No per-phase timing~~ | ~~Low~~ | ✅ Fixed — `durationMs` per phase, source, pipeline |
| ~~No GraphQL request logging~~ | ~~Low~~ | ✅ Fixed — yoga plugin logs duration + method |
| No source health monitoring | Low | No alerting when a source returns 0 events unexpectedly |
| Highline returns only 2 events | Low | May need to paginate or fetch more calendar pages |

---

## Next Steps (prioritized)

1. **Run full pipeline** with all 15 sources to validate new adapters in production
2. **Deployment** — scheduled pipeline runs, hosted DB (Turso), deployed API + UI
3. **Activate API-based sources** — get Ticketmaster API key (free), Bandsintown app ID
4. **Source health monitoring** — alert when a source returns 0 events unexpectedly
5. **Web UI polish** — fuzzy search, filtering, mobile responsive, better event cards
6. **More sources** — see `VENUES.md` (Slim's Last Chance via do206.com, more Dice venues)
