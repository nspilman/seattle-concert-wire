import { NavLink, Outlet } from "react-router-dom";
import { useQuery } from "../../hooks/useQuery";
import { ANALYTICS_SUMMARY_QUERY } from "../../graphql";

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="bg-gray-900 rounded-lg p-4">
      <div className="text-2xl font-bold text-white">{value}</div>
      <div className="text-sm text-gray-400 mt-1">{label}</div>
    </div>
  );
}

const tabs = [
  { to: "/analytics/health", label: "Health" },
  { to: "/analytics/quality", label: "Quality" },
  { to: "/analytics/content", label: "Content" },
  { to: "/analytics/sources", label: "Sources" },
  { to: "/analytics/issues", label: "Issues" },
];

export function AnalyticsLayout() {
  const { data, loading } = useQuery(ANALYTICS_SUMMARY_QUERY);
  const summary = data?.analyticsSummary;

  return (
    <div>
      <h1 className="text-2xl font-bold text-white mb-4">Analytics</h1>

      {!loading && summary && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mb-6">
          <StatCard label="Total Events" value={summary.totalEvents} />
          <StatCard label="Venues" value={summary.totalVenues} />
          <StatCard label="Artists" value={summary.totalArtists} />
          <StatCard label="Sources" value={summary.totalSources} />
          <StatCard label="Multi-Source Events" value={summary.multiSourceEvents} />
          <StatCard
            label="Latest Run"
            value={summary.latestRunDurationMs ? `${(summary.latestRunDurationMs / 1000).toFixed(1)}s` : "N/A"}
          />
        </div>
      )}

      <div className="flex gap-1 border-b border-gray-800 mb-6">
        {tabs.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `px-4 py-2 text-sm font-medium rounded-t-lg transition-colors ${
                isActive
                  ? "bg-gray-800 text-purple-400 border-b-2 border-purple-400"
                  : "text-gray-400 hover:text-gray-200 hover:bg-gray-900"
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </div>

      <Outlet />
    </div>
  );
}
