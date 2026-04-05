/** Bandsintown API event response shape */
export interface BandsintownRawEvent {
  id: string;
  title: string;
  datetime: string; // ISO datetime
  description?: string;
  venue: {
    name: string;
    city: string;
    region: string;
    country: string;
    latitude: string; // String in Bandsintown API
    longitude: string;
    street_address?: string;
  };
  lineup: string[];
  offers: Array<{
    type: string;
    url: string;
    status: string;
  }>;
  artist: {
    name: string;
    thumb_url?: string;
    image_url?: string;
    url?: string;
  };
  artist_id?: string;
  url?: string;
}

/** Shape of the full API response (array of events) */
export type BandsintownApiResponse = BandsintownRawEvent[];
