/** LD+JSON Event schema as embedded in Highline Seattle calendar pages. */
export interface HighlineRawEvent {
  "@context"?: string;
  "@type": "Event";
  name: string;
  image?: string;
  url: string;
  description?: string;
  typicalAgeRange?: string;
  location: {
    "@type": "Place";
    name: string;
    sameAs?: string;
    address: {
      "@type"?: "PostalAddress";
      streetAddress?: string;
      addressLocality?: string;
      addressRegion?: string;
      postalCode?: string;
      addressCountry?: string;
    };
  };
  offers?: {
    "@type"?: "AggregateOffer" | "Offer";
    name?: string;
    category?: string;
    lowPrice?: string;
    highPrice?: string;
    priceCurrency?: string;
    availability?: string;
    url?: string;
    validFrom?: string;
  };
  performer?: Array<{
    "@type": "MusicGroup" | "Person";
    name: string;
  }>;
  /**
   * startDate is NOT present in Highline's LD+JSON.
   * The adapter injects it by scraping the HTML calendar grid.
   */
  startDate?: string;
}
