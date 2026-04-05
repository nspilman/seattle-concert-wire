import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { gql, SEARCH_QUERY } from "../graphql";
import { EventCard } from "../components/EventCard";

interface SearchResults {
  events: Array<{
    id: number;
    title: string;
    eventDate: string;
    startTime?: string | null;
    eventUrl?: string | null;
    imageUrl?: string | null;
    venue?: { id: number; name: string; slug: string; city: string } | null;
    artists?: Array<{ id: number; name: string; slug: string }>;
  }>;
  artists: Array<{
    id: number;
    name: string;
    slug: string;
    imageUrl?: string | null;
    eventCount: number;
  }>;
  venues: Array<{
    id: number;
    name: string;
    slug: string;
    city: string;
    eventCount: number;
  }>;
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const q = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(q);
  const [results, setResults] = useState<SearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQuery(q);
  }, [q]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults(null);
      return;
    }

    setLoading(true);
    setError(null);

    const timer = setTimeout(async () => {
      try {
        const data = await gql<{ search: SearchResults }>(SEARCH_QUERY, {
          query: query.trim(),
          limit: 50,
        });
        setResults(data.search);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSearchParams({ q: query });
  }

  const totalResults =
    (results?.events.length ?? 0) +
    (results?.artists.length ?? 0) +
    (results?.venues.length ?? 0);

  return (
    <div>
      <form onSubmit={handleSubmit} className="mb-8">
        <div className="relative max-w-2xl">
          <svg
            className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
            />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearchParams({ q: e.target.value });
            }}
            placeholder="Search events, artists, venues..."
            autoFocus
            className="w-full bg-gray-800/80 border border-gray-700 rounded-xl pl-12 pr-4 py-3 text-lg text-gray-200 placeholder-gray-500 focus:outline-none focus:border-purple-500 focus:ring-2 focus:ring-purple-500/30 transition-all"
          />
        </div>
      </form>

      {loading && <p className="text-gray-500">Searching...</p>}
      {error && <p className="text-red-400">Error: {error}</p>}

      {query.trim().length < 2 && (
        <p className="text-gray-500 text-center py-12">
          Type at least 2 characters to search
        </p>
      )}

      {results && totalResults === 0 && (
        <p className="text-gray-500 text-center py-12">
          No results for "{query}"
        </p>
      )}

      {results && totalResults > 0 && (
        <div className="space-y-8">
          {/* Venues */}
          {results.venues.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
                <span className="text-purple-400">📍</span>
                Venues
                <span className="text-sm font-normal text-gray-500">
                  ({results.venues.length})
                </span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {results.venues.map((venue) => (
                  <Link
                    key={venue.slug}
                    to={`/venues/${venue.slug}`}
                    className="border border-gray-800 rounded-lg p-4 hover:border-purple-500/50 transition-colors bg-gray-900/50"
                  >
                    <h3 className="text-white font-medium">{venue.name}</h3>
                    <div className="flex justify-between items-center mt-2">
                      <span className="text-sm text-gray-400">
                        {venue.city}
                      </span>
                      <span className="text-xs text-gray-500">
                        {venue.eventCount} events
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Artists */}
          {results.artists.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
                <span className="text-purple-400">🎵</span>
                Artists
                <span className="text-sm font-normal text-gray-500">
                  ({results.artists.length})
                </span>
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {results.artists.map((artist) => (
                  <Link
                    key={artist.slug}
                    to={`/artists/${artist.slug}`}
                    className="border border-gray-800 rounded-lg p-4 hover:border-purple-500/50 transition-colors bg-gray-900/50 flex items-center gap-3"
                  >
                    {artist.imageUrl ? (
                      <img
                        src={artist.imageUrl}
                        alt={artist.name}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-gray-800 flex items-center justify-center text-gray-500 text-lg">
                        🎵
                      </div>
                    )}
                    <div>
                      <h3 className="text-white font-medium">{artist.name}</h3>
                      <span className="text-xs text-gray-500">
                        {artist.eventCount} events
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* Events */}
          {results.events.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-white mb-3 flex items-center gap-2">
                <span className="text-purple-400">🎸</span>
                Events
                <span className="text-sm font-normal text-gray-500">
                  ({results.events.length})
                </span>
              </h2>
              <div className="space-y-3">
                {results.events.map((event) => (
                  <EventCard key={event.id} event={event} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
