/**
 * Raw event shape from STG Presents (Seattle Theatre Group) calendar.
 *
 * Parsed from LD+JSON (`@type: "Event"`) blocks embedded in the calendar page
 * at stgpresents.org/calendar. Each event has its own LD+JSON script tag.
 *
 * STG operates multiple venues:
 *   - The Paramount Theatre
 *   - The Moore Theatre
 *   - The Neptune Theatre
 *   - Kerry Hall
 */
export interface StgRawEvent {
  /** Event name from LD+JSON `name` or the HTML title */
  title: string;
  /** ISO date from LD+JSON `startDate`, e.g. "2026-04-15" */
  startDate: string;
  /** ISO date from LD+JSON `endDate` */
  endDate?: string;
  /** Venue name from `location.name` */
  venueName: string;
  /** Venue address from `location.address` */
  venueAddress?: string;
  /** Full URL to the event detail page from `offers.url` */
  eventUrl?: string;
  /** Event image URL */
  imageUrl?: string;
  /** Description text (may contain HTML entities) */
  description?: string;
  /** Start time string, e.g. "8:00 PM" (from HTML, not LD+JSON) */
  startTime?: string;
}
