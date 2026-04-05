import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_SOURCES_QUERY } from "../../graphql";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

export function SourcesPage() {
  const { data, loading, error } = useQuery(ANALYTICS_SOURCES_QUERY);

  if (loading) return <p className="text-gray-500">Loading sources data...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;

  const eventsPerSource = data?.eventsPerSource ?? [];
  const sourceOverlap = data?.sourceOverlap ?? [];
  const provenanceWinRates = data?.provenanceWinRates ?? [];
  const sourceExclusivity = data?.sourceExclusivity ?? [];

  // Build overlap matrix
  const overlapSources = [
    ...new Set([
      ...sourceOverlap.map((o: any) => o.source1),
      ...sourceOverlap.map((o: any) => o.source2),
    ]),
  ] as string[];
  const overlapMap: Record<string, Record<string, number>> = {};
  sourceOverlap.forEach((o: any) => {
    if (!overlapMap[o.source1]) overlapMap[o.source1] = {};
    if (!overlapMap[o.source2]) overlapMap[o.source2] = {};
    overlapMap[o.source1][o.source2] = o.sharedEvents;
    overlapMap[o.source2][o.source1] = o.sharedEvents;
  });

  // Group provenance win rates by source
  const winRateSources = [...new Set(provenanceWinRates.map((p: any) => p.sourceName))] as string[];
  const winRateFields = [...new Set(provenanceWinRates.map((p: any) => p.fieldName))] as string[];
  const winRateMap: Record<string, Record<string, { wins: number; total: number; winRate: number }>> = {};
  provenanceWinRates.forEach((p: any) => {
    if (!winRateMap[p.sourceName]) winRateMap[p.sourceName] = {};
    winRateMap[p.sourceName][p.fieldName] = { wins: p.wins, total: p.total, winRate: p.winRate };
  });

  // Exclusivity chart data
  const exclusivityData = sourceExclusivity.map((s: any) => ({
    sourceName: s.sourceName,
    exclusiveEvents: s.exclusiveEvents,
    sharedEvents: s.totalEvents - s.exclusiveEvents,
    exclusivityRate: Math.round((s.exclusivityRate ?? 0) * 100),
  }));

  function winRateColor(rate: number): string {
    if (rate >= 0.7) return "text-green-400";
    if (rate >= 0.4) return "text-yellow-400";
    return "text-red-400";
  }

  return (
    <div className="space-y-8">
      {/* Events Per Source */}
      {eventsPerSource.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Events per Source</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={eventsPerSource}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="sourceName" tick={{ fill: "#9ca3af", fontSize: 12 }} />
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

      {/* Source Overlap Matrix */}
      {overlapSources.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Source Overlap Matrix</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-2 pr-4"></th>
                  {overlapSources.map((s) => (
                    <th key={s} className="py-2 px-3 text-center">{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {overlapSources.map((row) => (
                  <tr key={row} className="border-b border-gray-800/50">
                    <td className="py-2 pr-4 text-gray-300 font-medium">{row}</td>
                    {overlapSources.map((col) => {
                      const val = row === col ? "—" : (overlapMap[row]?.[col] ?? 0);
                      const isHighlight = typeof val === "number" && val > 0;
                      return (
                        <td
                          key={col}
                          className={`py-2 px-3 text-center font-mono text-xs ${
                            row === col
                              ? "text-gray-600"
                              : isHighlight
                              ? "text-purple-400 bg-purple-900/20"
                              : "text-gray-500"
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Provenance Win Rates */}
      {winRateSources.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Provenance Win Rates</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-2 pr-4">Source</th>
                  {winRateFields.map((f) => (
                    <th key={f} className="py-2 px-3 text-center">{f}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {winRateSources.map((source) => (
                  <tr key={source} className="border-b border-gray-800/50 even:bg-gray-900/50">
                    <td className="py-2 pr-4 text-gray-300 font-medium">{source}</td>
                    {winRateFields.map((field) => {
                      const entry = winRateMap[source]?.[field];
                      if (!entry) return <td key={field} className="py-2 px-3 text-center text-gray-600">—</td>;
                      return (
                        <td key={field} className={`py-2 px-3 text-center font-mono text-xs ${winRateColor(entry.winRate)}`}>
                          {Math.round(entry.winRate * 100)}%
                          <span className="text-gray-600 ml-1">({entry.wins}/{entry.total})</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Source Exclusivity */}
      {exclusivityData.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Source Exclusivity</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={exclusivityData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="sourceName" tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <YAxis tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Bar dataKey="exclusiveEvents" stackId="events" fill="#f59e0b" name="Exclusive Events" />
                <Bar dataKey="sharedEvents" stackId="events" fill="#06b6d4" name="Shared Events" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}
