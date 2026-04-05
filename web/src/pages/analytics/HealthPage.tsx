import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_HEALTH_QUERY } from "../../graphql";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";

const PHASE_COLORS: Record<string, string> = {
  fetchMs: "#a855f7",
  parseMs: "#3b82f6",
  normalizeMs: "#22c55e",
  artistMatchMs: "#f59e0b",
  venueMatchMs: "#f43f5e",
  storeMs: "#06b6d4",
};

const PHASE_LABELS: Record<string, string> = {
  fetchMs: "Fetch",
  parseMs: "Parse",
  normalizeMs: "Normalize",
  artistMatchMs: "Artist Match",
  venueMatchMs: "Venue Match",
  storeMs: "Store",
};

export function HealthPage() {
  const { data, loading, error } = useQuery(ANALYTICS_HEALTH_QUERY);

  if (loading) return <p className="text-gray-500">Loading health data...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;

  const runs = data?.pipelineRuns ?? [];

  // Build phase timing data from the latest run's sourceRuns
  const latestRun = runs[0];
  const phaseData =
    latestRun?.sourceRuns?.map((sr: any) => ({
      sourceName: sr.sourceName,
      fetchMs: sr.fetchMs ?? 0,
      parseMs: sr.parseMs ?? 0,
      normalizeMs: sr.normalizeMs ?? 0,
      artistMatchMs: sr.artistMatchMs ?? 0,
      venueMatchMs: sr.venueMatchMs ?? 0,
      storeMs: sr.storeMs ?? 0,
    })) ?? [];

  const eventCountData =
    latestRun?.sourceRuns?.map((sr: any) => ({
      sourceName: sr.sourceName,
      eventCount: sr.eventCount ?? 0,
    })) ?? [];

  return (
    <div className="space-y-8">
      {/* Pipeline Runs Table */}
      <section>
        <h2 className="text-lg font-semibold text-white mb-3">Pipeline Run History</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead>
              <tr className="border-b border-gray-800 text-gray-400">
                <th className="py-2 pr-4">Run ID</th>
                <th className="py-2 pr-4">Started At</th>
                <th className="py-2 pr-4">Duration</th>
                <th className="py-2 pr-4">Events</th>
                <th className="py-2 pr-4">Created</th>
                <th className="py-2 pr-4">Updated</th>
                <th className="py-2 pr-4">Linked</th>
                <th className="py-2 pr-4">Errors</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((run: any) => (
                <tr key={run.runId} className="border-b border-gray-800/50 even:bg-gray-900/50">
                  <td className="py-2 pr-4 font-mono text-xs text-gray-300">
                    {run.runId?.slice(0, 8)}
                  </td>
                  <td className="py-2 pr-4 text-gray-300">
                    {run.startedAt ? new Date(run.startedAt).toLocaleString() : "—"}
                  </td>
                  <td className="py-2 pr-4 text-gray-300">
                    {run.durationMs != null ? `${(run.durationMs / 1000).toFixed(1)}s` : "—"}
                  </td>
                  <td className="py-2 pr-4 text-white font-medium">{run.totalEvents ?? 0}</td>
                  <td className="py-2 pr-4 text-green-400">{run.totalCreated ?? 0}</td>
                  <td className="py-2 pr-4 text-blue-400">{run.totalUpdated ?? 0}</td>
                  <td className="py-2 pr-4 text-purple-400">{run.totalLinked ?? 0}</td>
                  <td className="py-2 pr-4 text-red-400">{run.totalErrors ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {runs.length === 0 && (
            <p className="text-gray-500 text-center py-8">No pipeline runs recorded yet.</p>
          )}
        </div>
      </section>

      {/* Phase Timing Stacked Bar Chart */}
      {phaseData.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">
            Phase Timing by Source (Latest Run)
          </h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={350}>
              <BarChart data={phaseData} layout="horizontal">
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="sourceName" tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <YAxis tick={{ fill: "#9ca3af", fontSize: 12 }} label={{ value: "ms", position: "insideLeft", fill: "#9ca3af" }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Legend wrapperStyle={{ color: "#9ca3af" }} />
                {Object.entries(PHASE_COLORS).map(([key, color]) => (
                  <Bar key={key} dataKey={key} stackId="timing" fill={color} name={PHASE_LABELS[key]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}

      {/* Source Event Count Bar Chart */}
      {eventCountData.length > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-white mb-3">
            Events per Source (Latest Run)
          </h2>
          <div className="bg-gray-900 rounded-lg p-4">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={eventCountData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#374151" />
                <XAxis dataKey="sourceName" tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <YAxis tick={{ fill: "#9ca3af", fontSize: 12 }} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#1f2937", border: "1px solid #374151", borderRadius: 8 }}
                  labelStyle={{ color: "#f3f4f6" }}
                  itemStyle={{ color: "#d1d5db" }}
                />
                <Bar dataKey="eventCount" fill="#a855f7" name="Events" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}
