# Seattle Venue Scraping Targets

## Currently Active Scrapers

| Venue | Adapter | Type | Status |
|-------|---------|------|--------|
| All Songkick-listed Seattle venues | `songkick` | HTML (LD+JSON) | ✅ Active |
| The Showbox | `axs-venue-showbox` | HTML (Cheerio) | ✅ Active |
| Showbox SoDo | `axs-venue-showbox` | HTML (Cheerio) | ✅ Active |
| Neumos | `axs-venue-neumos` | HTML (Cheerio) | ✅ Active |
| Barboza | `axs-venue-neumos` | HTML (Cheerio) | ✅ Active |
| Crystal Ballroom | `axs-venue-showbox` | HTML (Cheerio) | ✅ Active |
| Substation | `axs-venue-showbox` | HTML (Cheerio) | ✅ Active |
| WAMU Theater | `axs-venue-showbox` | HTML (Cheerio) | ✅ Active |
| El Corazon | `el-corazon` | HTML (Cheerio) | ✅ Active |
| The Funhouse | `el-corazon` | HTML (Cheerio) | ✅ Active |
| Tractor Tavern | `tractor-tavern` | HTML (Cheerio) | ✅ Active |
| Highline Bar | `highline` | HTML (LD+JSON + grid) | ✅ Active |
| The Paramount Theatre | `stg-presents` | HTML (LD+JSON) | ✅ Active |
| The Moore Theatre | `stg-presents` | HTML (LD+JSON) | ✅ Active |
| The Neptune Theatre | `stg-presents` | HTML (LD+JSON) | ✅ Active |
| Kerry Hall | `stg-presents` | HTML (LD+JSON) | ✅ Active |
| Nectar Lounge | `nectar-lounge` | HTML (sg-events widget) | ✅ Active |
| Hidden Hall | `nectar-lounge` | HTML (sg-events widget) | ✅ Active |
| Clock-Out Lounge | `clock-out-lounge` | HTML (LD+JSON) | ✅ Active |
| Conor Byrne Cooperative | `conor-byrne` | JSON API (VenuePilot GraphQL) | ✅ Active |

## API-Based (Need Keys)

| Venue | Adapter | Type | Status |
|-------|---------|------|--------|
| Various (by artist) | `bandsintown` | JSON API | ⏳ Needs app ID |
| The Crocodile, Tractor Tavern | `ticketmaster` | JSON API (Discovery v2) | ⏳ Needs API key (free at developer.ticketmaster.com) |

---

## New Targets — Ready to Build

### 1. Chop Suey
- **URL**: https://chopsuey.com/calendar/
- **Platform**: WordPress + TicketWeb "Event Discovery" plugin
- **Server-rendered**: ✅ Yes — full event data in initial HTML
- **Approach**: Parse `.tw-cal-event` containers or hidden popup dialogs `.tw-cal-event-popup`
- **Selectors**:
  - Event container: `.tw-plugin-calendar-list .tw-cal-event`
  - Title: `.tw-name a`
  - Date: `.tw-event-date`
  - Image: `.tw-image img`
  - Link: `.tw-name a[href]` (pattern: `/tm-event/{slug}/`)
  - Popup (richer data): `#tw-event-dialog-{id}`
  - Supporting acts: `.tw-attractions span`
  - Show time: `.tw-event-time-complete`
  - Doors time: `.tw-event-door-time-complete`
  - Ticket status: `.tw-buy-tix-btn` (classes: `.tw_onsale`, `.tw_soldout`, `.tw_cancelled`)
- **Bonus**: Inline JS array with structured event objects (`id`, `start`, `title`, `doors`, `displayTime`)
- **Priority**: HIGH
- **Status**: 🔨 Ready to build

### 2. Central Saloon
- **URL**: https://centralsaloon.com/music-events/
- **Platform**: WordPress + Modern Events Calendar (MEC) Lite v7.25.0
- **Server-rendered**: ✅ Yes — LD+JSON structured data + HTML
- **Approach**: Parse LD+JSON `@type: Event` blocks (same pattern as STG Presents)
- **LD+JSON fields**: `name`, `startDate`, `endDate`, `description`, `url`, `image`, `offers`
- **HTML Selectors** (fallback):
  - Event container: `.mec-event-article`
  - Title: `.mec-event-title a`
  - Date: `.mec-start-date-label`
  - Description: `.mec-event-description`
  - Image: `.mec-event-image a img`
- **Events page has ~28 events**
- **Priority**: HIGH
- **Status**: 🔨 Ready to build

### 3. The Royal Room
- **URL**: https://theroyalroomseattle.com/events/
- **Platform**: WordPress + wp-event-manager plugin
- **Server-rendered**: ✅ Yes — full event data in initial HTML
- **Approach**: Parse HTML with wp-event-manager selectors
- **Selectors**:
  - Event container: `div.event_listing`
  - Event wrapper: `div.wpem-event-layout-wrapper`
  - Title: `.wpem-event-title h3.wpem-heading-text`
  - Date/time: `.wpem-event-date-time-text` (e.g., "Tuesday, March 24, 2026 @ 06:30 PM")
  - Day: `.wpem-from-date .wpem-date`
  - Month: `.wpem-from-date .wpem-month`
  - Location: `.wpem-event-location-text`
  - Ticket type: `.wpem-event-ticket-type-text` (e.g., "Free")
  - Image: `.wpem-event-banner-img` (`data-back` attribute)
  - Link: `a.wpem-event-action-url`
- **Pagination**: 12 per page, may need to handle AJAX pagination
- **WP REST API also available**: `/wp-json/wp/v2/event_listing?per_page=100` (but event dates only in HTML content body)
- **Priority**: MEDIUM
- **Status**: 🔨 Ready to build

### 4. Dice Venues (Sunset Tavern + Vera Project)
- **API**: `https://partners-endpoint.dice.fm/api/v2/events`
- **Auth**: `x-api-key` header (keys extracted from widget configs)
- **Sunset Tavern config**:
  - API Key: `uZgJttkg0G75xfWU7xCDI7nOQO9xhwAH4mC9xjr3`
  - Venue: `The Sunset Tavern` (ID: 10639)
  - Filter: `filter[promoters][]=Bars+We+Like,+Inc+dba+Sunset+Tavern`
- **Vera Project config**:
  - API Key: `zVXg21HmAF43lbgnB79QM5CUzcHYG0Gx5M6DjHdD`
  - Venues: `The Vera Project`, `The Black Lodge` (ID: 12011)
- **Response fields**: `name`, `date` (UTC), `timezone`, `venue`, `artists[]`, `detailed_artists[]`, `lineup[]`, `description`, `status`, `sold_out`, `ticket_types[].price` (cents), `url`, `age_limit`, `location`, `images[]`, `genre_tags[]`
- **Pagination**: `page[size]`, `page[number]`, `links.next`
- **Priority**: HIGH — covers 2+ venues with rich data
- **Status**: 🔨 Ready to build

---

## Not Currently Scrapeable

| Venue | URL | Platform | Blocker | Workaround |
|-------|-----|----------|---------|------------|
| Slim's Last Chance | slimslastchance.com | Wix | JS-only rendering (iframe) | Could scrape via do206.com/venues/slims-last-chance-saloon |

---

## Closed / Defunct Venues

| Venue | Notes |
|-------|-------|
| Lo-Fi Performance Gallery | Permanently closed (confirmed Feb 2026). Domain parked on GoDaddy. |
| Columbia City Theater | Closed during COVID. Domain hijacked → spam redirect. |
| Madame Lou's | ECONNREFUSED — likely closed |
| The Rabbit Box | 404 on /events — likely closed |
| Nectar.la | Domain parked / for sale |

---

## Potential Future Additions

- **do206.com** — Seattle event aggregator with server-rendered HTML + schema.org microdata. Could scrape venue pages for Slim's Last Chance and other Wix/JS-only venues.
- **More Dice venues** — The Dice adapter pattern works for any venue using the Dice widget. Search for other Seattle venues on dice.fm.
- **Ticketmaster API expansion** — Once API key is obtained, can add any Ticketmaster/TicketWeb venue by ID.
