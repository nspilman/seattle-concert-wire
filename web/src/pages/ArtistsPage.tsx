import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "../hooks/useQuery";
import { ARTISTS_QUERY } from "../graphql";

type SortBy = "name" | "events";

export function ArtistsPage() {
  const { data, loading, error } = useQuery(ARTISTS_QUERY);
  const [sortBy, setSortBy] = useState<SortBy>("events");

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12 justify-center">
        <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-gray-400">Loading artists…</span>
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

  const artists = [...(data?.artists ?? [])].sort((a: any, b: any) => {
    if (sortBy === "events") return b.eventCount - a.eventCount;
    return a.name.localeCompare(b.name);
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-white">
          Artists
          <span className="text-gray-500 font-normal text-lg ml-2">
            {artists.length}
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
        {artists.map((artist: any) => (
          <Link
            key={artist.slug}
            to={`/artists/${artist.slug}`}
            className="group border border-gray-800 rounded-xl p-4 hover:border-gray-600 transition-all bg-gray-900/50 hover:bg-gray-900/80 flex items-center gap-3"
          >
            {artist.imageUrl ? (
              <img
                src={artist.imageUrl}
                alt={artist.name}
                className="w-12 h-12 rounded-full object-cover ring-2 ring-gray-700 group-hover:ring-purple-500/50 transition-all shrink-0"
              />
            ) : (
              <div className="w-12 h-12 rounded-full bg-gradient-to-br from-gray-700 to-gray-800 flex items-center justify-center text-gray-500 text-lg shrink-0 ring-2 ring-gray-700 group-hover:ring-purple-500/50 transition-all">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                  <path d="M9 19V6l12-3v13M9 19c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2zm12-3c0 1.105-1.343 2-3 2s-3-.895-3-2 1.343-2 3-2 3 .895 3 2z" />
                </svg>
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h2 className="text-white font-semibold group-hover:text-purple-400 transition-colors truncate">
                {artist.name}
              </h2>
              <span className="text-xs text-gray-500">
                {artist.eventCount} event{artist.eventCount !== 1 ? "s" : ""}
              </span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
