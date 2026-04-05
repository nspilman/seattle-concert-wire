/**
 * Raw event shape from the Tixr API (v1).
 *
 * Endpoint: GET https://www.tixr.com/v1/groups/{groupId}/events?cpk={cpk}
 * Response: JSON array of TixrRawEvent objects.
 */

export interface TixrVenue {
  name: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  timezone?: string;
}

export interface TixrGroup {
  id: number;
  name: string;
  subdomain?: string;
}

export interface TixrSale {
  name: string;
  current_price: number;
  state?: string;
}

export interface TixrMedia {
  url?: string;
  type?: string;
}

export interface TixrLineup {
  name?: string;
}

export interface TixrRawEvent {
  id: number;
  headline: string;
  name: string;
  description: string;
  start_date: number | null;
  end_date: number | null;
  doors_open_date: number | null;
  age_restriction: number | null;
  status: string;
  category: string;
  url: string;
  short_url?: string;
  flyer_url?: string;
  mobile_image_url?: string;
  venue: TixrVenue;
  group: TixrGroup;
  sales: TixrSale[];
  media: TixrMedia[];
  lineups: TixrLineup[];
  keywords?: string;
}
