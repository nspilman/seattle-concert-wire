import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "../hooks/useQuery";
import { VENUES_QUERY } from "../graphql";

type SortBy = "name" | "events";

export function VenuesPage() {
  const { data, loading, error } = useQuery(VENUES_QUERY);
  const [sortBy, setSortBy] = useState<SortBy>("events");

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12 justify-center">
        <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-gray-400">Loading venues…</span>
      </div>
    );
  }
  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/20 rounded-lg p-4 text-red-400">
        {error}
      </div>
    );
  }

  const venues = [...(data?.venues ?? [])].sort((a: any, b: any) => {
    if (sortBy === "events") return b.eventCount - a.eventCount;
    return a.name.localeCompare(b.name);
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">
          Venues
          <span className="text-gray-500 font-normal text-lg ml-2">
            {venues.length}
          </span>
        </h1>
        <div className="flex items-center gap-1 bg-gray-900 rounded-lg p-1 text-xs">
          <button
            onClick={() => setSortBy("events")}
            className={`px-3 py-1 rounded-md transition-all ${
              sortBy === "events"
                ? "bg-gray-700 text-white"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            By events
          </button>
          <button
            onClick={() => setSortBy("name")}
            className={`px-3 py-1 rounded-md transition-all ${
              sortBy === "name"
                ? "bg-gray-700 text-white"
                : "text-gray-400 hover:text-gray-200"
            }`}
          >
            A–Z
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {venues.map((venue: any) => (
          <Link
            key={venue.slug}
            to={`/venues/${venue.slug}`}
            className="group border border-gray-800 rounded-xl p-4 hover:border-gray-600 transition-all bg-gray-900/50 hover:bg-gray-900/80"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-white font-semibold group-hover:text-purple-400 transition-colors">
                  {venue.name}
                </h2>
                <span className="text-sm text-gray-500 mt-0.5 block">
                  {venue.city}
                </span>
              </div>
              <span className="shrink-0 text-xs font-medium px-2 py-1 rounded-full bg-gray-800 text-gray-400 tabular-nums">
                {venue.eventCount}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
