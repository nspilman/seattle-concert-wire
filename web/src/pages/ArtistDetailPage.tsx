import { useParams, Link } from "react-router-dom";
import { useQuery } from "../hooks/useQuery";
import { ARTIST_QUERY } from "../graphql";
import { EventCard } from "../components/EventCard";

export function ArtistDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, loading, error } = useQuery(ARTIST_QUERY, { slug });

  if (loading) return <p className="text-gray-500">Loading...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;
  if (!data?.artist) return <p className="text-gray-500">Artist not found.</p>;

  const artist = data.artist;

  return (
    <div>
      <Link
        to="/artists"
        className="text-sm text-gray-500 hover:text-gray-300 mb-4 inline-block"
      >
        ← Back to artists
      </Link>

      <div className="flex items-center gap-4 mb-6">
        {artist.imageUrl ? (
          <img
            src={artist.imageUrl}
            alt={artist.name}
            className="w-16 h-16 rounded-full object-cover"
          />
        ) : (
          <div className="w-16 h-16 rounded-full bg-gray-800 flex items-center justify-center text-gray-500 text-2xl">
            🎵
          </div>
        )}
        <h1 className="text-3xl font-bold text-white">{artist.name}</h1>
      </div>

      <h2 className="text-lg font-medium text-white mb-3">
        Events ({artist.events.length})
      </h2>

      <div className="space-y-3">
        {artist.events.map((event: any) => (
          <EventCard key={event.id} event={event} />
        ))}
      </div>

      {artist.events.length === 0 && (
        <p className="text-gray-500 text-center py-12">
          No events for this artist.
        </p>
      )}
    </div>
  );
}
