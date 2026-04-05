import { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { gql, SEARCH_QUERY } from "../graphql";

interface SearchResult {
  events: Array<{
    id: number;
    title: string;
    eventDate: string;
    venue?: { name: string; slug: string } | null;
    artists?: Array<{ name: string; slug: string }>;
  }>;
  artists: Array<{
    id: number;
    name: string;
    slug: string;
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

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query.trim()) return text;
  const regex = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  const parts = text.split(regex);
  return parts.map((part, i) =>
    regex.test(part) ? (
      <mark key={i} className="bg-purple-500/30 text-purple-200 rounded-sm px-0.5">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export function SearchBar() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Build flat list of navigable results for keyboard nav
  const flatResults = useCallback(() => {
    if (!results) return [];
    const items: Array<{ type: string; path: string; label: string }> = [];
    for (const venue of results.venues) {
      items.push({
        type: "venue",
        path: `/venues/${venue.slug}`,
        label: venue.name,
      });
    }
    for (const artist of results.artists) {
      items.push({
        type: "artist",
        path: `/artists/${artist.slug}`,
        label: artist.name,
      });
    }
    for (const event of results.events) {
      items.push({
        type: "event",
        path: `/events/${event.id}`,
        label: event.title,
      });
    }
    return items;
  }, [results]);

  // Debounced search
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (query.trim().length < 2) {
      setResults(null);
      setIsOpen(false);
      return;
    }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const data = await gql<{ search: SearchResult }>(SEARCH_QUERY, {
          query: query.trim(),
          limit: 8,
        });
        setResults(data.search);
        setIsOpen(true);
        setSelectedIndex(-1);
      } catch {
        setResults(null);
      } finally {
        setLoading(false);
      }
    }, 200);

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query]);

  // Close on click outside
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  // Keyboard navigation
  function handleKeyDown(e: React.KeyboardEvent) {
    const items = flatResults();
    if (!isOpen || items.length === 0) {
      if (e.key === "Escape") {
        setIsOpen(false);
        inputRef.current?.blur();
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex((prev) => Math.min(prev + 1, items.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex((prev) => Math.max(prev - 1, -1));
        break;
      case "Enter":
        e.preventDefault();
        if (selectedIndex >= 0 && selectedIndex < items.length) {
          navigate(items[selectedIndex].path);
          setIsOpen(false);
          setQuery("");
          inputRef.current?.blur();
        }
        break;
      case "Escape":
        setIsOpen(false);
        inputRef.current?.blur();
        break;
    }
  }

  const totalResults =
    (results?.events.length ?? 0) +
    (results?.artists.length ?? 0) +
    (results?.venues.length ?? 0);

  let currentFlatIndex = -1;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <svg
          className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500"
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
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (results && query.trim().length >= 2) setIsOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder="Search events, artists, venues..."
          className="w-full sm:w-64 lg:w-80 bg-gray-800/80 border border-gray-700 rounded-lg pl-9 pr-3 py-1.5 text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-purple-500 focus:ring-1 focus:ring-purple-500/50 transition-colors"
        />
        {loading && (
          <div className="absolute right-2.5 top-1/2 -translate-y-1/2">
            <div className="w-4 h-4 border-2 border-gray-600 border-t-purple-400 rounded-full animate-spin" />
          </div>
        )}
        {!loading && query && (
          <button
            onClick={() => {
              setQuery("");
              setResults(null);
              setIsOpen(false);
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-500 hover:text-gray-300 text-xs"
          >
            ✕
          </button>
        )}
      </div>

      {/* Results dropdown */}
      {isOpen && results && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-gray-900 border border-gray-700 rounded-lg shadow-2xl shadow-black/50 overflow-hidden z-[100] max-h-[70vh] overflow-y-auto">
          {totalResults === 0 ? (
            <div className="px-4 py-6 text-center text-gray-500 text-sm">
              No results for "{query}"
            </div>
          ) : (
            <>
              {/* Venues */}
              {results.venues.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500 bg-gray-900/80 sticky top-0">
                    Venues
                  </div>
                  {results.venues.map((venue) => {
                    currentFlatIndex++;
                    const idx = currentFlatIndex;
                    return (
                      <Link
                        key={`v-${venue.slug}`}
                        to={`/venues/${venue.slug}`}
                        onClick={() => {
                          setIsOpen(false);
                          setQuery("");
                        }}
                        className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors ${
                          idx === selectedIndex
                            ? "bg-purple-600/20 text-white"
                            : "text-gray-300 hover:bg-gray-800"
                        }`}
                      >
                        <span className="text-base shrink-0">📍</span>
                        <div className="flex-1 min-w-0">
                          <div className="truncate">
                            {highlightMatch(venue.name, query)}
                          </div>
                          <div className="text-xs text-gray-500">
                            {venue.city} · {venue.eventCount} events
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* Artists */}
              {results.artists.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500 bg-gray-900/80 sticky top-0">
                    Artists
                  </div>
                  {results.artists.map((artist) => {
                    currentFlatIndex++;
                    const idx = currentFlatIndex;
                    return (
                      <Link
                        key={`a-${artist.slug}`}
                        to={`/artists/${artist.slug}`}
                        onClick={() => {
                          setIsOpen(false);
                          setQuery("");
                        }}
                        className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors ${
                          idx === selectedIndex
                            ? "bg-purple-600/20 text-white"
                            : "text-gray-300 hover:bg-gray-800"
                        }`}
                      >
                        <span className="text-base shrink-0">🎵</span>
                        <div className="flex-1 min-w-0">
                          <div className="truncate">
                            {highlightMatch(artist.name, query)}
                          </div>
                          <div className="text-xs text-gray-500">
                            {artist.eventCount} events
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* Events */}
              {results.events.length > 0 && (
                <div>
                  <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-gray-500 bg-gray-900/80 sticky top-0">
                    Events
                  </div>
                  {results.events.map((event) => {
                    currentFlatIndex++;
                    const idx = currentFlatIndex;
                    return (
                      <Link
                        key={`e-${event.id}`}
                        to={`/events/${event.id}`}
                        onClick={() => {
                          setIsOpen(false);
                          setQuery("");
                        }}
                        className={`flex items-center gap-3 px-3 py-2 text-sm transition-colors ${
                          idx === selectedIndex
                            ? "bg-purple-600/20 text-white"
                            : "text-gray-300 hover:bg-gray-800"
                        }`}
                      >
                        <span className="text-base shrink-0">🎸</span>
                        <div className="flex-1 min-w-0">
                          <div className="truncate">
                            {highlightMatch(event.title, query)}
                          </div>
                          <div className="text-xs text-gray-500 flex gap-2">
                            <span>{formatDate(event.eventDate)}</span>
                            {event.venue && <span>@ {event.venue.name}</span>}
                          </div>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}

              {/* Footer */}
              <div className="px-3 py-2 text-[10px] text-gray-600 border-t border-gray-800 flex justify-between">
                <span>{totalResults} results</span>
                <span>↑↓ navigate · ↵ select · esc close</span>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
