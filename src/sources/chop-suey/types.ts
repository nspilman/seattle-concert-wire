/**
 * Raw event shape parsed from Chop Suey's TicketWeb calendar HTML.
 *
 * The calendar page at chopsuey.com/calendar/ uses the TicketWeb
 * "Event Discovery" plugin. Each event has a card in the calendar list
 * and a richer popup dialog with show time, doors time, and supporting acts.
 */
export interface ChopSueyRawEvent {
  /** Event title (headliner) */
  title: string;
  /** Event date string, e.g. "Saturday, April 12, 2026" */
  date: string;
  /** Event page URL, e.g. "https://chopsuey.com/tm-event/some-slug/" */
  url?: string;
  /** URL slug extracted from the event link */
  slug?: string;
  /** Poster/flyer image URL */
  imageUrl?: string;
  /** Show time string, e.g. "8:00 PM" */
  showTime?: string;
  /** Doors time string, e.g. "7:00 PM" */
  doorsTime?: string;
  /** Supporting acts / additional attractions */
  supportingActs: string[];
  /** Ticket status: "onsale" | "soldout" | "cancelled" | undefined */
  ticketStatus?: "onsale" | "soldout" | "cancelled";
}
