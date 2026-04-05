/** LD+JSON MusicEvent schema as embedded in Songkick HTML pages */
export interface SongkickRawEvent {
  "@type": "MusicEvent" | "Event";
  name: string;
  startDate: string;
  endDate?: string;
  url: string;
  location: {
    "@type": "Place";
    name: string;
    address: {
      "@type"?: "PostalAddress";
      streetAddress?: string;
      addressLocality: string;
      addressRegion?: string;
      addressCountry?: string;
    };
    geo?: {
      "@type"?: "GeoCoordinates";
      latitude: number;
      longitude: number;
    };
  };
  performer: Array<{
    "@type": "MusicGroup" | "Person";
    name: string;
    url?: string;
  }>;
  offers?: {
    "@type"?: "Offer";
    url?: string;
    price?: string;
    priceCurrency?: string;
    availability?: string;
  };
  image?: string;
  description?: string;
}
