/**
 * Raw event shape from the Dice.fm Partners API (v2).
 *
 * Endpoint: GET https://partners-endpoint.dice.fm/api/v2/events
 * Auth: x-api-key header
 */

export interface DiceTicketType {
  id: string;
  name: string;
  price: {
    face_value: number; // cents
    total: number; // cents, includes fees
    currency: string;
  };
  sold_out: boolean;
}

export interface DiceArtist {
  name: string;
  headliner?: boolean;
}

export interface DiceDetailedArtist {
  name: string;
  headliner?: boolean;
  image_url?: string;
  external_url?: string;
}

export interface DiceImage {
  url: string;
  width?: number;
  height?: number;
}

export interface DiceRawEvent {
  id: string;
  name: string;
  date: string; // UTC ISO datetime
  date_end?: string;
  timezone: string; // IANA timezone, e.g. "America/Los_Angeles"
  venue: string; // venue name
  venues?: Array<{ name: string; id?: number }>;
  artists?: string[];
  detailed_artists?: DiceDetailedArtist[];
  lineup?: Array<{ details: string }>;
  description?: string;
  raw_description?: string;
  status?: string;
  sold_out?: boolean;
  ticket_types?: DiceTicketType[];
  url: string;
  age_limit?: string;
  location?: string;
  images?: DiceImage[];
  event_images?: Record<string, DiceImage>;
  genre_tags?: string[];
}

/** Shape of the Dice API paginated response */
export interface DiceApiResponse {
  data: DiceRawEvent[];
  links: {
    self: string;
    next: string | null;
  };
}
