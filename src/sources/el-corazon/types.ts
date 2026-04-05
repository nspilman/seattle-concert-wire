/**
 * Raw event shape scraped from El Corazon / The Funhouse calendar page.
 *
 * The calendar at elcorazonseattle.com/calendar stores event data in hidden
 * `.ec-col-item` divs that a FullCalendar JS widget reads at runtime.
 * We parse those same divs server-side with Cheerio.
 */
export interface ElCorazonRawEvent {
  /** Event title from `.title` */
  title: string;
  /** Start date string, e.g. "March 22, 2026" */
  startDate: string;
  /** End date string, e.g. "March 22, 2026" */
  endDate: string;
  /** Doors time, e.g. "7:00 pm" */
  doorsTime: string;
  /** Show time, e.g. "8:00 pm" */
  showTime: string;
  /** Venue/room name: "El Corazon" or "The Funhouse" */
  venueName: string;
  /** Headlining artist(s) from `.calendar-headliners` */
  headliners: string;
  /** Support act(s) from `.calendar-supports` */
  supports: string;
  /** Relative URL to the show detail page, e.g. "/shows/some-event" */
  detailUrl: string;
  /** Event image URL */
  imageUrl?: string;
  /** CSS class name used for calendar color coding */
  className?: string;
}
