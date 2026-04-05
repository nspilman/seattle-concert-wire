/**
 * Raw event shape parsed from Clock-Out Lounge LD+JSON data.
 *
 * The events page at clockoutlounge.com/events/ embeds structured data
 * as `application/ld+json` script blocks with `@type: "Event"`.
 * We parse those server-side with Cheerio.
 */
export interface ClockOutRawEvent {
  /** Event title */
  name: string;
  /** ISO datetime string, e.g. "2026-03-24T19:00:00-07:00" */
  startDate: string;
  /** ISO datetime string (optional) */
  endDate?: string;
  /** HTML-encoded event description */
  description?: string;
  /** Event poster/image URL */
  image?: string;
  /** Event page URL */
  url?: string;
  /** Venue/location info from LD+JSON */
  location?: {
    name?: string;
    address?: {
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
      postalCode?: string;
    };
  };
  /** Ticket/pricing info from LD+JSON */
  offers?: {
    price?: string;
    priceCurrency?: string;
    url?: string;
    availability?: string;
  };
  /** Performer info (often just "Organization" on this site) */
  performer?: string | { name?: string }[];
}
