import { useState, useMemo } from "react";
import { useQuery } from "../hooks/useQuery";
import { EVENTS_QUERY } from "../graphql";
import { EventCard } from "../components/EventCard";

type Tab = "upcoming" | "past";

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

export function EventsPage() {
  const [tab, setTab] = useState<Tab>("upcoming");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const today = useMemo(() => todayStr(), []);

  const variables: Record<string, any> = { limit: 200 };

  if (tab === "upcoming") {
    variables.dateFrom = dateFrom || today;
    if (dateTo) variables.dateTo = dateTo;
  } else {
    // Past events: everything before today
    variables.dateTo = dateTo || today;
    if (dateFrom) variables.dateFrom = dateFrom;
  }

  const { data, loading, error } = useQuery(EVENTS_QUERY, variables);

  const events = data?.events ?? [];

  // For past tab, reverse order (most recent past first)
  const sortedEvents =
    tab === "past" ? [...events].reverse() : events;

  return (
    <div>
      {/* Header with tabs */}
      <div className="flex flex-col gap-4 mb-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 bg-gray-900 rounded-lg p-1">
            <button
              onClick={() => {
                setTab("upcoming");
                setDateFrom("");
                setDateTo("");
              }}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
                tab === "upcoming"
                  ? "bg-purple-600 text-white shadow-sm"
                  : "text-gray-400 hover:text-gray-200"
              }`}
            >
              Upcoming
            </button>
            <button
              onClick={() => {
                setTab("past");
                setDateFrom("");
                setDateTo("");
              }}
              className={`px-4 py-1.5 rounded-md text-sm font-medium transition-all ${
                tab === "past"
                  ? "bg-gray-700 text-white shadow-sm"
                  : "text-gray-400 hover:text-gray-200"
              }`}
            >
              Past
            </button>
          </div>

          <div className="flex gap-2 items-center text-sm">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-gray-200 text-sm focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500/30 transition-all"
              placeholder="From"
            />
            <span className="text-gray-600">→</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-gray-200 text-sm focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500/30 transition-all"
            />
            {(dateFrom || dateTo) && (
              <button
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="text-gray-500 hover:text-gray-300 hover:bg-gray-800 rounded-md w-7 h-7 flex items-center justify-center transition-colors"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Loading / Error states */}
      {loading && (
        <div className="flex items-center gap-3 py-12 justify-center">
          <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-gray-400">Loading events…</span>
        </div>
      )}
      {error && (
        <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-4 text-red-400">
          {error}
        </div>
      )}

      {data && (
        <>
          <p className="text-sm text-gray-500 mb-4">
            {sortedEvents.length} {tab === "upcoming" ? "upcoming" : "past"} event{sortedEvents.length !== 1 ? "s" : ""}
          </p>
          <div className="space-y-3">
            {sortedEvents.map((event: any) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>
          {sortedEvents.length === 0 && (
            <div className="text-center py-16">
              <div className="text-4xl mb-3">🎵</div>
              <p className="text-gray-400 text-lg">
                {tab === "upcoming"
                  ? "No upcoming events found"
                  : "No past events found"}
              </p>
              <p className="text-gray-600 text-sm mt-1">
                {tab === "upcoming"
                  ? "Try expanding your date range"
                  : "Events will appear here once they've passed"}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
