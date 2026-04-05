/**
 * Raw event shape scraped from the Nectar Lounge / Hidden Hall events page.
 *
 * The events page at nectarlounge.com/events/ uses a WordPress plugin
 * with `.sg-events` widget that lists events for both Nectar Lounge
 * (data-group-id="2463") and Hidden Hall (data-group-id="748").
 * We parse the rendered HTML server-side with Cheerio.
 */
export interface NectarRawEvent {
  /** Event title from `.sg-events__event-title-link` */
  title: string;
  /** Month abbreviation, e.g. "MAR" from `.sg-events__event-month` */
  month: string;
  /** Day of month, e.g. "22" from `.sg-events__event-day` */
  day: string;
  /** Year, e.g. "2026" from `.sg-events__event-year` */
  year: string;
  /** Start time, e.g. "8:00 PM" from `.sg-events__event-start` */
  startTime: string;
  /** Venue name: "Nectar Lounge" or "Hidden Hall" from `.sg-events__event-venue-name` */
  venueName: string;
  /** Ticket link URL from `.sg-events__event-ticket-link` href */
  ticketUrl?: string;
  /** Age restriction text, e.g. "21+" from `.sg-events__event-age-restriction` */
  ageRestriction?: string;
  /** Event detail page URL from the title link href */
  eventUrl?: string;
}
