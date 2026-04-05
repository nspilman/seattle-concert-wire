/**
 * Raw event shape from the Ticketmaster Discovery API v2.
 * https://developer.ticketmaster.com/products-and-docs/apis/discovery-api/v2/
 *
 * This covers events from Ticketmaster, TicketWeb, Live Nation,
 * and other Ticketmaster-family platforms.
 */
export interface TicketmasterRawEvent {
  id: string;
  name: string;
  type: string;
  url: string;
  locale?: string;
  images?: Array<{
    url: string;
    width: number;
    height: number;
    ratio?: string;
    fallback?: boolean;
  }>;
  dates: {
    start: {
      localDate?: string; // "2026-04-15"
      localTime?: string; // "20:00:00"
      dateTime?: string; // ISO 8601
    };
    status?: {
      code: string; // "onsale", "offsale", "cancelled", etc.
    };
  };
  info?: string;
  pleaseNote?: string;
  priceRanges?: Array<{
    type: string;
    currency: string;
    min: number;
    max: number;
  }>;
  _embedded?: {
    venues?: Array<{
      id: string;
      name: string;
      city?: { name: string };
      state?: { name: string; stateCode: string };
      country?: { name: string; countryCode: string };
      address?: { line1: string };
      location?: { latitude: string; longitude: string };
      url?: string;
    }>;
    attractions?: Array<{
      id: string;
      name: string;
      type: string;
      url?: string;
      images?: Array<{ url: string; width: number; height: number }>;
    }>;
  };
}

/**
 * Wrapper for the Discovery API paginated response.
 */
export interface TicketmasterApiResponse {
  _embedded?: {
    events?: TicketmasterRawEvent[];
  };
  page?: {
    size: number;
    totalElements: number;
    totalPages: number;
    number: number;
  };
}
