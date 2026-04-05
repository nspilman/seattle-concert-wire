# Seattle Shows — Plan

Consolidated from PROGRESS.md, PRODUCTION.md, IMPLEMENTATION.md, and VENUES.md.

## Known Issues / Tech Debt

| Issue | Severity | Details |
|-------|----------|---------|
| No source health monitoring | Low | No alerting when a source returns 0 events unexpectedly |
| Highline returns only 2 events | Low | May need to paginate or fetch more calendar pages |

---

## Plan

### 1. Deployment & Infrastructure
- [ ] Deploy API server (Railway / Render / Fly.io)
- [ ] Set up GitHub Actions CI (tests on PR, deploy on merge)
- [ ] Scheduled pipeline cron via GitHub Actions (2x daily)
- [ ] Bluesky bot posting as part of scheduled pipeline run
- [ ] Build frontend for production → deploy to Cloudflare Pages / Vercel (with API proxy)
- [ ] Artifact cleanup cron (delete runs older than 30 days)
- [ ] Log rotation (logrotate or PM2 built-in)

### 2. Source Expansion
- [ ] Get free Ticketmaster API key (developer.ticketmaster.com) → enables Crocodile + more
- [ ] Get Bandsintown app ID → enables any artist on platform
- [ ] Slim's Last Chance via do206.com scraping
- [ ] Discover + add more Dice venues in Seattle

### 3. Pipeline & API Hardening
- [ ] Run full pipeline with all 20+ adapters to validate end-to-end
- [ ] Source health monitoring — alert when a source returns 0 events
- [ ] DataLoader for GraphQL N+1 query batching
- [ ] Response caching on frequently-hit queries

### 4. Web UI Polish
- [ ] Fuzzy search + filtering improvements
- [ ] Mobile responsive layout
- [ ] Better event cards

### 5. Monitoring
- [ ] OpenTelemetry → Grafana Cloud (traces, metrics, source health alerts)
