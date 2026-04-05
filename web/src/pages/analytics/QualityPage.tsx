import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_QUALITY_QUERY } from "../../graphql";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

export function QualityPage() {
  const { data, loading, error } = useQuery(ANALYTICS_QUALITY_QUERY);

  if (loading) return <p className="text-gray-500">Loading quality data...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;

  const fieldCompleteness = data?.fieldCompleteness ?? [];
  const bySource = data?.fieldCompletenessBySource ?? [];
  const multiSource = data?.multiSourceEvents ?? [];

  // Group by-source data for heatmap table
  const sources = [...new Set(bySource.map((r: any) => r.sourceName))];
  const fields = [...new Set(bySource.map((r: any) => r.fieldName))];
  const fillRateMap: Record<string, Record<string, number>> = {};
  bySource.forEach((r: any) => {
    if (!fillRateMap[r.sourceName]) fillRateMap[r.sourceName] = {};
    fillRateMap[r.sourceName][r.fieldName] = r.fillRate;
  });

  function heatColor(rate: number): string {
    if (rate >= 0.9) return "bg-green-900/60 text-green-300";
    if (rate >= 0.7) return "bg-green-900/30 text-green-400";
    if (rate >= 0.5) return "bg-yellow-900/30 text-yellow-400";
    if (rate >= 0.3) return "bg-orange-900/30 text-orange-400";
    return "bg-red-900/30 text-red-400";
  }

  const completenessData = fieldCompleteness.map((f: any) => ({
    fieldName: f.fieldName,
    fillRate: Math.round(f.fillRate * 100),
  }));

  return (
    <div className="space-y-8">
      {/* Field Completeness Bar Chart */}
      {completenessData.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">Field Completeness</h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={Math.max(250, completenessData.length * 35)}>
              <BarChart data={completenessData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis type="number" domain={[0, 100]} tick={{ fill: "#9ca3af", fontSize: 12 }} unit="%" />
                <YAxis dataKey="fieldName" type="category" width={120} tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  formatter={(value: any) => [`${value}%`, "Fill Rate"]}
                />
                <Bar dataKey="fillRate" fill="#22c55e" name="Fill Rate %" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Field Completeness by Source Heatmap */}
      {sources.length > 0 && fields.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">
            Field Completeness by Source
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-2 pr-4">Field</th>
                  {sources.map((s: any) => (
                    <th key={s} className="py-2 px-3 text-center">{s}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {fields.map((field: any) => (
                  <tr key={field} className="border-b border-gray-800/50">
                    <td className="py-2 pr-4 text-gray-300">{field}</td>
                    {sources.map((source: any) => {
                      const rate = fillRateMap[source]?.[field] ?? 0;
                      return (
                        <td key={source} className={`py-2 px-3 text-center font-mono text-xs rounded ${heatColor(rate)}`}>
                          {Math.round(rate * 100)}%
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

      {/* Multi-Source Events */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-3">
          Multi-Source Events ({multiSource.length})
        </h2>
        {multiSource.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-gray-800 text-gray-400">
                  <th className="py-2 pr-4">Event ID</th>
                  <th className="py-2 pr-4">Title</th>
                  <th className="py-2 pr-4">Sources</th>
                  <th className="py-2 pr-4">Source Names</th>
                </tr>
              </thead>
              <tbody>
                {multiSource.map((evt: any) => (
                  <tr key={evt.eventId} className="border-b border-gray-800/50 even:bg-gray-900/50">
                    <td className="py-2 pr-4 font-mono text-xs text-gray-400">{evt.eventId}</td>
                    <td className="py-2 pr-4 text-gray-200">{evt.title}</td>
                    <td className="py-2 pr-4 text-purple-400 font-medium">{evt.sourceCount}</td>
                    <td className="py-2 pr-4 text-gray-400">
                      {evt.sourceNames?.join(", ") ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-gray-500 text-center py-8">No multi-source events found.</p>
        )}
      </section>
    </div>
  );
}
