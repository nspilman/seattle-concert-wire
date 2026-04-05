/**
 * Raw event shape from the VenuePilot GraphQL API.
 */
export interface ConorByrneRawEvent {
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
