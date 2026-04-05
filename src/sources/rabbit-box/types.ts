/**
 * Raw event shape from the Squarespace JSON API.
 *
 * The events page at therabbitboxseattle.com/events?format=json returns
 * a JSON object with an `items` array. Each item represents a calendar
 * event with the fields below.
 */
export interface RabbitBoxRawEvent {
  /** Event ID */
  id: string;
  /** Event title */
  title: string;
  /** Start date as epoch milliseconds */
  startDate: number;
  /** End date as epoch milliseconds */
  endDate: number;
  /** Relative URL path, e.g. "/events/some-event-slug" */
  fullUrl: string;
  /** Venue/location info */
  location?: {
    addressTitle?: string;
    addressLine1?: string;
    addressLine2?: string;
  };
  /** HTML body/description */
  body?: string;
  /** Featured image URL */
  assetUrl?: string;
  /** URL slug for the event */
  urlId?: string;
  /** Tags/categories */
  tags?: string[];
}
