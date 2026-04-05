/**
 * Raw event shape from the Google Calendar API (v3).
 *
 * Endpoint: GET https://clients6.google.com/calendar/v3/calendars/{calendarId}/events
 * Auth: API key as query param
 */

export interface GoogleCalendarRawEvent {
  id: string;
  status: "confirmed" | "tentative" | "cancelled";
  summary?: string;
  description?: string;
  htmlLink: string;
  start: {
    /** ISO datetime for timed events (e.g. "2026-04-15T20:00:00-07:00") */
    dateTime?: string;
    /** ISO date for all-day events (e.g. "2026-04-15") */
    date?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
  };
  recurringEventId?: string;
}

/** Shape of the Google Calendar API list response */
export interface GoogleCalendarApiResponse {
  kind: string;
  summary: string;
  timeZone: string;
  items: GoogleCalendarRawEvent[];
  nextPageToken?: string;
}
