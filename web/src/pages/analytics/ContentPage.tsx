import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_CONTENT_QUERY } from "../../graphql";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { Link } from "react-router-dom";

export function ContentPage() {
  const { data, loading, error } = useQuery(ANALYTICS_CONTENT_QUERY);

  if (loading) return <p className="text-gray-500">Loading content data...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;

  const eventsPerVenue = data?.eventsPerVenue ?? [];
  const eventsPerDayOfWeek = data?.eventsPerDayOfWeek ?? [];
  const eventsPerDate = data?.eventsPerDate ?? [];
  const topArtists = data?.topArtists ?? [];

  return (
    <div className="space-y-8">
      {/* Events Per Venue */}
      {eventsPerVenue.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Events per Venue (Top 15)</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={400}>
              <BarChart data={eventsPerVenue} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis type="number" tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <YAxis dataKey="venueName" type="category" width={160} tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Bar dataKey="eventCount" fill="#a855f7" name="Events" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Events Per Day of Week */}
      {eventsPerDayOfWeek.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Events by Day of Week</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={eventsPerDayOfWeek}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="dayName" tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <YAxis tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Bar dataKey="eventCount" fill="#3b82f6" name="Events" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Events Per Date Timeline */}
      {eventsPerDate.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Events Timeline</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={eventsPerDate}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="date" tick={{ fill: "#9ca3af", fontSize: 11 }} angle={-45} textAnchor="end" height={60} />
                <YAxis tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Line type="monotone" dataKey="eventCount" stroke="#22c55e" strokeWidth={2} dot={{ fill: "#22c55e", r: 3 }} name="Events" />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Top Artists Table */}
      {topArtists.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Top Artists</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-2 pr-4">#</th>
                  <th className="py-2 pr-4">Artist</th>
                  <th className="py-2 pr-4">Events</th>
                  <th className="py-2 pr-4">Venues</th>
                </tr>
              </thead>
              <tbody>
                {topArtists.map((artist: any, i: number) => (
                  <tr key={artist.artistSlug} className="border-b border-gray-800/50 even:bg-gray-900/50">
                    <td className="py-2 pr-4 text-gray-500">{i + 1}</td>
                    <td className="py-2 pr-4">
                      <Link to={`/artists/${artist.artistSlug}`} className="text-purple-400 hover:text-purple-300">
                        {artist.artistName}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-white font-medium">{artist.eventCount}</td>
                    <td className="py-2 pr-4 text-gray-300">{artist.venueCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
