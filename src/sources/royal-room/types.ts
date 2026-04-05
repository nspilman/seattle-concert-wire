/**
 * Raw event shape parsed from The Royal Room HTML.
 *
 * The events page at theroyalroomseattle.com/events/ uses the
 * wp-event-manager WordPress plugin. Event data is embedded in
 * server-rendered HTML — no LD+JSON available.
 */
export interface RoyalRoomRawEvent {
  /** Event title */
  title: string;
  /** Full date/time text, e.g. "Tuesday, March 24, 2026 @ 06:30 PM" */
  dateTimeText: string;
  /** Day of month from .wpem-date, e.g. "24" */
  day?: string;
  /** Month abbreviation from .wpem-month, e.g. "Mar" */
  month?: string;
  /** Venue/location text */
  location?: string;
  /** Ticket type text, e.g. "Free" or "Paid" */
  ticketType?: string;
  /** Event banner image URL (from data-back attribute) */
  imageUrl?: string;
  /** Event detail page URL */
  eventUrl?: string;
}
