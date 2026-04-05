/**
 * Raw event shape from the VenuePilot GraphQL API.
 * Shared across all VenuePilot-powered venues.
 */
export interface VenuePilotRawEvent {
  id: number;
  name: string;
  date: string; // "YYYY-MM-DD"
  doorTime: string | null; // "HH:MM:SS"
  startTime: string | null; // "HH:MM:SS"
  endTime: string | null;
  minimumAge: number | null;
  description: string | null;
  status: string | null; // "Tickets", "Free", "Sold Out"
  ticketsUrl: string | null;
  venue: { name: string } | null;
  artists: Array<{ id: number; name: string }>;
  announceArtists: Array<{
    name: string;
    spotify: string | null;
    instagram: string | null;
  }>;
  announceImages: Array<{
    name: string;
    versions: {
      cover: { src: string } | null;
    } | null;
  }>;
}

export interface VenuePilotConfig {
  /** Unique adapter name, e.g. "conor-byrne" or "baba-yaga" */
  name: string;
  /** VenuePilot account ID */
  accountId: number;
  /** Default venue name if API doesn't provide one */
  venueName: string;
  /** City */
  city: string;
  /** Origin header for CORS (the venue's website domain) */
  origin: string;
}
