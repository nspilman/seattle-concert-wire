/**
 * Raw event shape scraped from the Tractor Tavern calendar page.
 *
 * The calendar at tractortavern.com/calendar uses a TicketWeb-powered
 * event listing widget. Each event card lives in a `.flexmedia--artistevents`
 * container with title, date/time, price, age restriction, and ticket link.
 */
export interface TractorTavernRawEvent {
  /** Event title (may include artist names and show descriptors) */
  title: string;
  /** Raw date/time string, e.g. "Mar 22 @ 08:00 PM" */
  dateTimeString: string;
  /** Price string, e.g. "$25.08" or "$25.08 - $110.57" */
  price?: string;
  /** Age restriction, e.g. "Age Limit: 21+" */
  ageRestriction?: string;
  /** TicketWeb ticket purchase URL */
  ticketUrl?: string;
  /** TicketWeb event ID parsed from the ticket URL */
  ticketWebEventId?: string;
  /** Event image URL (if present) */
  imageUrl?: string;
}
