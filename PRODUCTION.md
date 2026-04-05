# Production Deployment Guide

## Architecture Overview

```
┌─────────────────┐     ┌──────────────┐     ┌─────────────┐
│  Pipeline (cron) │────▶│  Turso DB    │◀────│  GraphQL API │
│  Scrapes 15+     │     │  (libsql)    │     │  (yoga)      │
│  venue sources   │     │              │     │  Port 4000   │
└─────────────────┘     └──────────────┘     └──────┬──────┘
                                                     │
                                              ┌──────▼──────┐
                                              │  React SPA   │
                                              │  (Vite)      │
                                              │  Port 5173   │
                                              └─────────────┘
```

**Three processes to run:**
1. **GraphQL API server** — always running, serves the web UI
2. **Pipeline** — runs on a schedule (e.g., every 6 hours), scrapes venues and stores events
3. **Web frontend** — static build served by API server or CDN

---

## Database: Turso (libsql)

The project uses **Turso**, a hosted libsql (SQLite fork) database. In development it uses a local `file:local.db`. In production it connects to a Turso cloud instance.

### Setup Turso

```bash
# Install Turso CLI
brew install tursodatabase/tap/turso

# Create a database
turso db create seattle-shows

# Get connection info
turso db show seattle-shows --url    # → libsql://seattle-shows-<you>.turso.io
turso db tokens create seattle-shows  # → your auth token
```

### Environment Variables

```bash
TURSO_DATABASE_URL=libsql://seattle-shows-<you>.turso.io
TURSO_AUTH_TOKEN=<your-token>
```

That's it — the app reads these from the environment and connects automatically. Migrations run on startup.

For **local development**, you don't need Turso at all:
```bash
# serve-local.ts uses file:local.db by default (no env vars needed)
npx tsx src/serve-local.ts
```

---

## Environment Variables (Complete)

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `TURSO_DATABASE_URL` | **Yes** (prod) | `file:local.db` (dev) | Turso connection URL |
| `TURSO_AUTH_TOKEN` | **Yes** (prod) | — | Turso auth token |
| `TICKETMASTER_API_KEY` | No | — | Enables Ticketmaster adapter (free at developer.ticketmaster.com) |
| `BANDSINTOWN_APP_ID` | No | — | Enables Bandsintown adapter |
| `LOG_LEVEL` | No | `info` | `debug`, `info`, `warn`, `error` |
| `LOG_DIR` | No | `./logs` | Directory for log file output |
| `LOG_FILE` | No | `true` | Set to `false` to disable file logging |
| `PORT` | No | `4000` | GraphQL server port |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | No | — | OpenTelemetry collector (e.g., Grafana Cloud) |
| `OTEL_EXPORTER_OTLP_HEADERS` | No | — | OTel auth headers |
| `OTEL_SERVICE_NAME` | No | `venue-scraper` | Service name in traces |
| `NODE_ENV` | No | — | Set to `production` for prod behavior |

---

## Commands

### Development
```bash
# Install dependencies
npm install

# Start API server (serves existing local DB data, no scraping)
npx tsx src/serve-local.ts

# Start API server + scrape fresh data in background
npx tsx src/serve-local.ts --scrape

# Start frontend dev server (proxies to localhost:4000)
cd web && npm run dev

# Run pipeline manually (uses Turso creds from .env)
npx tsx src/index.ts run

# Run pipeline for a single source
npx tsx src/index.ts run --source songkick

# Run pipeline resuming from a specific phase
npx tsx src/index.ts run --from-phase artist-match

# Run tests
npm test

# Type check
npm run typecheck
```

### Production
```bash
# Run the GraphQL API server (connects to Turso)
npx tsx src/index.ts serve --port 4000

# Run the pipeline (connects to Turso, scrapes all sources)
npx tsx src/index.ts run

# Build the frontend for production
cd web && npm run build
# Output: web/dist/ (serve statically)
```

---

## Deployment Options

### Option A: Railway / Render / Fly.io (Recommended)

Easiest path — deploy as two services:

**1. API Server (always-on)**
```
Build command: npm install
Start command: npx tsx src/index.ts serve --port $PORT
```

**2. Pipeline (cron job)**
```
Build command: npm install
Start command: npx tsx src/index.ts run
Schedule: every 6 hours (0 */6 * * *)
```

**3. Frontend** — build `web/dist/` and deploy to Vercel/Netlify/Cloudflare Pages with API proxy.

Both services share the same `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` env vars.

### Option B: Docker

```dockerfile
FROM node:20-alpine AS base
WORKDIR /app
COPY package*.json ./
RUN npm ci --production=false

COPY . .

# API server
CMD ["npx", "tsx", "src/index.ts", "serve", "--port", "4000"]
EXPOSE 4000
```

```bash
docker build -t seattle-shows .
docker run -p 4000:4000 \
  -e TURSO_DATABASE_URL=libsql://... \
  -e TURSO_AUTH_TOKEN=... \
  seattle-shows
```

For the pipeline cron:
```bash
docker run --rm \
  -e TURSO_DATABASE_URL=libsql://... \
  -e TURSO_AUTH_TOKEN=... \
  seattle-shows npx tsx src/index.ts run
```

### Option C: VPS with PM2

```bash
# Install PM2
npm install -g pm2

# Start API server
pm2 start "npx tsx src/index.ts serve" --name api

# Add pipeline cron (every 6 hours)
pm2 start "npx tsx src/index.ts run" --name pipeline --cron "0 */6 * * *" --no-autorestart

# Save and enable startup
pm2 save
pm2 startup
```

---

## Database Migrations

Migrations run automatically on startup (`migrate()` is called in both `serve-local.ts` and `index.ts`). Migration files are in `src/db/migrations/`.

### Current migrations:
- `0000_dazzling_jackal.sql` — Core tables (sources, venues, artists, events, edges)
- `0001_lethal_iron_monger.sql` — Field provenance table
- `0002_overjoyed_nitro.sql` — Pipeline run history tables

### Generating new migrations:
```bash
# After modifying src/db/schema.ts:
npm run db:generate
# Review the generated SQL in src/db/migrations/
```

### Manual migration (if needed):
```bash
# Point at your Turso DB
TURSO_DATABASE_URL=libsql://... TURSO_AUTH_TOKEN=... npm run db:migrate
```

---

## Source Adapters

### Scrape-based (no API keys needed — work out of the box)

| Adapter | Venues | Method |
|---------|--------|--------|
| Songkick | All Seattle metro | LD+JSON from HTML |
| AXS (Showbox) | Showbox, Showbox SoDo | HTML scrape |
| AXS (Neumos) | Neumos, Barboza | HTML scrape |
| El Corazon | El Corazon, Funhouse | HTML scrape |
| Tractor Tavern | Tractor Tavern | HTML scrape |
| Highline | Highline Bar | LD+JSON + HTML |
| STG Presents | Paramount, Moore, Neptune | MEC WordPress plugin |
| Nectar Lounge | Nectar Lounge, Hidden Hall | sg-events widget |
| Clock-Out Lounge | Clock-Out Lounge | LD+JSON |
| VenuePilot (Conor Byrne) | Conor Byrne Cooperative | GraphQL API |
| VenuePilot (Baba Yaga) | Baba Yaga | GraphQL API |
| Chop Suey | Chop Suey | TicketWeb HTML |
| Central Saloon | Central Saloon | MEC LD+JSON |
| The Royal Room | The Royal Room | wp-event-manager HTML |
| Dice (Sunset Tavern) | The Sunset Tavern | Dice Partners API |
| Dice (Vera Project) | Vera Project, Black Lodge | Dice Partners API |
| Rabbit Box | The Rabbit Box Theatre | Squarespace JSON API |

### API-based (require free API keys)

| Adapter | Venues | Setup |
|---------|--------|-------|
| Ticketmaster | The Crocodile, Tractor Tavern | Get free key at developer.ticketmaster.com → set `TICKETMASTER_API_KEY` |
| Bandsintown | Any on platform | Get app ID → set `BANDSINTOWN_APP_ID` |

---

## Monitoring & Observability

### Logging

Structured JSON logs via pino. In development, `pino-pretty` formats them.

```bash
# Logs go to console + ./logs/venue-scraper.log
# Disable file logging:
LOG_FILE=false npx tsx src/index.ts run
```

Every pipeline run gets a `runId` (8-char UUID prefix) threaded through all logs. Use it to correlate:
```bash
grep "44888da5" logs/venue-scraper.log
```

### OpenTelemetry (optional)

Set up Grafana Cloud (or any OTLP collector):

```bash
OTEL_EXPORTER_OTLP_ENDPOINT=https://otlp-gateway-prod-us-central-0.grafana.net/otlp
OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic <base64-encoded-credentials>"
OTEL_SERVICE_NAME=seattle-shows
```

Exports:
- **Traces** — per-phase spans (fetch, parse, normalize, store), HTTP fetch spans, GraphQL request spans
- **Metrics** — pipeline.runs, pipeline.duration, events.processed, events.stored, fetch.duration, fetch.errors, graphql.request.duration

When no endpoint is set, OTel is a no-op (zero overhead).

### Pipeline Run History

Every pipeline run is persisted to the `pipeline_runs` and `source_runs` tables. View in the Analytics dashboard (Health tab) or query directly:

```sql
SELECT run_id, started_at, duration_ms, total_events, total_created, total_errors
FROM pipeline_runs ORDER BY id DESC LIMIT 10;

SELECT source_name, event_count, dropped, warnings, duration_ms
FROM source_runs WHERE pipeline_run_id = (SELECT MAX(id) FROM pipeline_runs);
```

### Validation

The pipeline validates every event after normalization:
- **Errors** (event dropped): past dates, <3 char titles, HTML in titles, all-numeric artist names
- **Warnings** (event kept, flagged): far-future dates, long titles, malformed URLs, duplicate/venue-matching artists

Validation stats are persisted per source in `source_runs.dropped` and `source_runs.warnings`.

---

## Data Pipeline Details

### Phase Architecture
```
fetch → parse → normalize → [validate] → artist-match → venue-match → store
```

Each phase saves artifacts to `artifacts/runs/<timestamp>/<source>/`:
- `01-fetch.html` or `01-fetch.json`
- `02-parsed.json`
- `03-normalized.json`
- `04-artist-matching.json`
- `05-venue-matching.json`
- `06-store-result.json`

Resume from any phase: `npx tsx src/index.ts run --from-phase artist-match`

### Deduplication

Events are deduped by **venue + date + headliner title match**. When the same event comes from multiple sources:
1. Higher-priority source "wins" each field
2. Field-level provenance tracks which source provided what
3. Lower-priority source is "linked" (creates an `event_sources` record)

### Priority Ranking
Lower number = higher priority (wins field conflicts):
- **5** — Aggregators (Songkick)
- **7** — Venue-direct scrapers (all others)

---

## Production Hardening Checklist

### Before first deploy
- [ ] Create Turso database and set env vars
- [ ] Run initial pipeline to populate data: `npx tsx src/index.ts run`
- [ ] Verify API serves data: `curl http://localhost:4000/graphql -X POST -H 'Content-Type: application/json' -d '{"query":"{ events(limit:3) { title eventDate } }"}'`
- [ ] Build frontend: `cd web && npm run build`
- [ ] Deploy API server + schedule pipeline cron

### Already implemented ✅
- [x] DB indices on `events(event_date)`, `events(venue_id)`, `event_artists(artist_id)`, `event_sources(event_id)`
- [x] HTTP fetch retries (3 attempts with exponential backoff, 1s/2s/4s)
- [x] Graceful shutdown handler (close server + DB on SIGTERM/SIGINT, 10s force timeout)
- [x] CORS lockdown (empty origins in production by default, configurable via `CORS_ALLOWED_ORIGINS`)
- [x] GraphQL introspection disabled in production (enable with `GRAPHQL_INTROSPECTION=true`)
- [x] `/health` endpoint for load balancer checks
- [x] Multi-stage Dockerfile with non-root user and healthcheck
- [x] Pipeline validation phase (drops bad events, flags warnings)
- [x] Issues dashboard (`/analytics/issues`) showing source health + near-duplicates

### Remaining improvements
- [ ] Get free Ticketmaster API key to enable Crocodile coverage
- [ ] Set up log rotation (logrotate or PM2 built-in)
- [ ] DataLoader for GraphQL N+1 query batching
- [ ] Artifact cleanup cron (delete runs older than 30 days)
- [ ] Response caching on frequently-hit queries
- [ ] GitHub Actions CI (run tests on PR, deploy on merge)

---

## Troubleshooting

### Pipeline source returns 0 events
Check if the venue website changed its HTML structure. Run with debug logging:
```bash
LOG_LEVEL=debug npx tsx src/index.ts run --source <name>
```
Check the saved artifact `01-fetch.html` to see what was fetched.

### Database locked errors
If running pipeline and server simultaneously against `file:local.db`, SQLite can lock. Solutions:
- Use Turso (handles concurrent access)
- Use WAL mode: `PRAGMA journal_mode=WAL;`

### GraphQL returns empty data
1. Check if the DB has events: `sqlite3 local.db "SELECT COUNT(*) FROM events;"`
2. Check if the server is running: `curl http://localhost:4000/graphql`
3. Check if migrations ran: look for tables in `sqlite3 local.db ".tables"`

### Frontend can't reach API
The Vite dev server proxies `/graphql` to `localhost:4000`. Make sure the API server is running. For production, configure your web server/CDN to proxy `/graphql` to the API.
