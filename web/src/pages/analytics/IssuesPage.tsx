import { Link } from "react-router-dom";
import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_ISSUES_QUERY } from "../../graphql";

const STATUS_STYLES: Record<string, { bg: string; text: string; dot: string }> = {
  healthy: { bg: "bg-green-500/10", text: "text-green-400", dot: "bg-green-400" },
  warning: { bg: "bg-yellow-500/10", text: "text-yellow-400", dot: "bg-yellow-400" },
  critical: { bg: "bg-red-500/10", text: "text-red-400", dot: "bg-red-400" },
};

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function IssuesPage() {
  const { data, loading, error } = useQuery(ANALYTICS_ISSUES_QUERY);

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12 justify-center">
        <div className="w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full animate-spin" />
        <span className="text-gray-400">Loading issues…</span>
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

  const sourceHealth = data?.sourceHealth ?? [];
  const nearDuplicates = data?.nearDuplicates ?? [];

  const criticalCount = sourceHealth.filter((s: any) => s.status === "critical").length;
  const warningCount = sourceHealth.filter((s: any) => s.status === "warning").length;

  return (
    <div className="space-y-8">
      {/* ── Source Health Grid ── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Source Health</h2>
          <div className="flex gap-3 text-xs">
            {criticalCount > 0 && (
              <span className="text-red-400">{criticalCount} critical</span>
            )}
            {warningCount > 0 && (
              <span className="text-yellow-400">{warningCount} warning</span>
            )}
            {criticalCount === 0 && warningCount === 0 && (
              <span className="text-green-400">All healthy</span>
            )}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {sourceHealth
            .sort((a: any, b: any) => {
              const order: Record<string, number> = { critical: 0, warning: 1, healthy: 2 };
              return (order[a.status] ?? 3) - (order[b.status] ?? 3);
            })
            .map((source: any) => {
              const style = STATUS_STYLES[source.status] ?? STATUS_STYLES.healthy;
              return (
                <div
                  key={source.sourceName}
                  className={`border border-gray-800 rounded-xl p-4 ${style.bg}`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <div className={`w-2 h-2 rounded-full ${style.dot}`} />
                    <span className="text-white font-medium text-sm">
                      {source.sourceName}
                    </span>
                    <span className={`ml-auto text-[10px] uppercase font-bold ${style.text}`}>
                      {source.status}
                    </span>
                  </div>
                  <p className="text-xs text-gray-400 mb-2">{source.message}</p>
                  <div className="flex gap-4 text-xs text-gray-500">
                    <span>
                      <span className="text-gray-300">{source.latestEventCount}</span> events
                    </span>
                    {source.avgEventCount > 0 && (
                      <span>
                        avg <span className="text-gray-300">{Math.round(source.avgEventCount)}</span>
                      </span>
                    )}
                    {source.dropped > 0 && (
                      <span className="text-red-400">{source.dropped} dropped</span>
                    )}
                    {source.warnings > 0 && (
                      <span className="text-yellow-400">{source.warnings} warnings</span>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      </section>

      {/* ── Near Duplicates ── */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-white">Near Duplicates</h2>
          <span className="text-xs text-gray-500">
            Events at same venue on same date
          </span>
        </div>

        {nearDuplicates.length === 0 ? (
          <div className="border border-gray-800 rounded-xl p-6 text-center">
            <span className="text-green-400 text-sm">No near duplicates found</span>
          </div>
        ) : (
          <div className="border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-800 text-gray-500 text-xs uppercase">
                  <th className="text-left p-3">Date</th>
                  <th className="text-left p-3">Venue</th>
                  <th className="text-left p-3">Event 1</th>
                  <th className="text-left p-3">Event 2</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-800/50">
                {nearDuplicates.map((dup: any, i: number) => (
                  <tr key={i} className="hover:bg-gray-800/30">
                    <td className="p-3 text-gray-400 whitespace-nowrap">
                      {formatDate(dup.eventDate)}
                    </td>
                    <td className="p-3 text-gray-300 whitespace-nowrap">
                      {dup.venueName}
                    </td>
                    <td className="p-3">
                      <Link
                        to={`/events/${dup.eventId1}`}
                        className="text-purple-400 hover:text-purple-300"
                      >
                        {dup.title1}
                      </Link>
                    </td>
                    <td className="p-3">
                      <Link
                        to={`/events/${dup.eventId2}`}
                        className="text-purple-400 hover:text-purple-300"
                      >
                        {dup.title2}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
