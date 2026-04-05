/**
 * Raw event shape scraped from AEG/AXS venue pages.
 * Used by Showbox, Neumos, Barboza, and other AEG-operated venues.
 */
export interface AxsRawEvent {
  /** Event title from the <h3> link text */
  title: string;
  /** Detail page URL (relative or absolute) */
  detailUrl: string;
  /** Support acts / opening artists (from <h4> or <p> tags) */
  supportActs: string[];
  /** Raw date string, e.g. "Sun, Mar 22, 2026 Show 8:00 PM" */
  dateString: string;
  /** Venue name extracted from the date string or page context */
  venueName: string;
  /** AXS ticket purchase URL */
  ticketUrl?: string;
  /** Event image URL (from images.discovery-prod.axs.com) */
  imageUrl?: string;
  /** AXS event ID parsed from the URL */
  axsEventId?: string;
}
