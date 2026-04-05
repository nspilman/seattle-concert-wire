import { useParams, Link } from "react-router-dom";
import { useQuery } from "../hooks/useQuery";
import { VENUE_QUERY } from "../graphql";
import { EventCard } from "../components/EventCard";

export function VenueDetailPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, loading, error } = useQuery(VENUE_QUERY, { slug });

  if (loading) return <p className="text-gray-500">Loading...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;
  if (!data?.venue) return <p className="text-gray-500">Venue not found.</p>;

  const venue = data.venue;

  return (
    <div>
      <Link
        to="/venues"
        className="text-sm text-gray-500 hover:text-gray-300 mb-4 inline-block"
      >
        ← Back to venues
      </Link>

      <h1 className="text-3xl font-bold text-white mb-1">{venue.name}</h1>
      <p className="text-gray-400 mb-6">
        {venue.address && <span>{venue.address}, </span>}
        {venue.city}
      </p>

      <h2 className="text-lg font-medium text-white mb-3">
        Events ({venue.events.length})
      </h2>

      <div className="space-y-3">
        {venue.events.map((event: any) => (
          <EventCard key={event.id} event={event} />
        ))}
      </div>

      {venue.events.length === 0 && (
        <p className="text-gray-500 text-center py-12">
          No events at this venue.
        </p>
      )}
    </div>
  );
}
