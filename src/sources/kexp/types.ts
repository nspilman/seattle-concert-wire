/**
 * Raw event shape scraped from KEXP events page HTML.
 *
 * Each event on https://kexp.org/events/kexp-events/ is an
 * `article.aldryn-events-article` with embedded `.addeventatc`
 * structured data spans for reliable date/time parsing.
 */
export interface KexpRawEvent {
  /** Event title (from .addeventatc span.title or .EventItem-body h3 a) */
  title: string;
  /** Start datetime string from .addeventatc span.start, e.g. "03/20/2026 19:00" */
  startDatetime: string;
  /** End datetime string from .addeventatc span.end (optional) */
  endDatetime?: string;
  /** Timezone from .addeventatc span.timezone, e.g. "America/Los_Angeles" */
  timezone: string;
  /** Venue/location text from .addeventatc span.location */
  location: string;
  /** Relative event URL, e.g. "/events/kexp-events/six-degrees-week-2026/" */
  eventUrl?: string;
  /** Relative image URL from .EventItem-image .SquareImage-image src */
  imageUrl?: string;
  /** HTML description from .EventItem-description */
  description?: string;
}
