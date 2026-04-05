import { BrowserRouter, Routes, Route, Link, NavLink, Navigate } from "react-router-dom";
import { EventsPage } from "./pages/EventsPage";
import { EventDetailPage } from "./pages/EventDetailPage";
import { VenuesPage } from "./pages/VenuesPage";
import { VenueDetailPage } from "./pages/VenueDetailPage";
import { ArtistsPage } from "./pages/ArtistsPage";
import { ArtistDetailPage } from "./pages/ArtistDetailPage";
import { SearchPage } from "./pages/SearchPage";
import { AnalyticsLayout } from "./pages/analytics/AnalyticsLayout";
import { HealthPage } from "./pages/analytics/HealthPage";
import { QualityPage } from "./pages/analytics/QualityPage";
import { ContentPage } from "./pages/analytics/ContentPage";
import { SourcesPage } from "./pages/analytics/SourcesPage";
import { IssuesPage } from "./pages/analytics/IssuesPage";
import { SearchBar } from "./components/SearchBar";

const navItems = [
  { to: "/", label: "Events", end: true },
  { to: "/venues", label: "Venues" },
  { to: "/artists", label: "Artists" },
  { to: "/analytics", label: "Analytics" },
];

function Layout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <nav className="border-b border-gray-800/80 bg-gray-950/90 backdrop-blur-xl sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center gap-6">
          <Link
            to="/"
            className="text-lg font-bold text-white tracking-tight shrink-0 flex items-center gap-2 hover:opacity-80 transition-opacity"
          >
            <span className="text-xl">🎸</span>
            <span className="hidden sm:inline bg-gradient-to-r from-white to-gray-300 bg-clip-text text-transparent">
              Seattle Shows
            </span>
          </Link>

          <div className="flex gap-1 text-sm shrink-0">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `px-3 py-1.5 rounded-md transition-all ${
                    isActive
                      ? "text-white bg-gray-800"
                      : "text-gray-400 hover:text-gray-200 hover:bg-gray-800/50"
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </div>

          <div className="ml-auto hidden sm:block">
            <SearchBar />
          </div>
        </div>
        {/* Mobile search bar */}
        <div className="sm:hidden px-4 pb-2">
          <SearchBar />
        </div>
      </nav>

      <main className="max-w-6xl mx-auto px-4 py-6">{children}</main>

      {/* Footer */}
      <footer className="border-t border-gray-800/50 mt-12">
        <div className="max-w-6xl mx-auto px-4 py-6 flex items-center justify-between text-xs text-gray-600">
          <span>Seattle venue event aggregator</span>
          <span>Scraped from 15+ sources</span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<EventsPage />} />
          <Route path="/events/:id" element={<EventDetailPage />} />
          <Route path="/venues" element={<VenuesPage />} />
          <Route path="/venues/:slug" element={<VenueDetailPage />} />
          <Route path="/artists" element={<ArtistsPage />} />
          <Route path="/artists/:slug" element={<ArtistDetailPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/analytics" element={<AnalyticsLayout />}>
            <Route index element={<Navigate to="/analytics/health" replace />} />
            <Route path="health" element={<HealthPage />} />
            <Route path="quality" element={<QualityPage />} />
            <Route path="content" element={<ContentPage />} />
            <Route path="sources" element={<SourcesPage />} />
            <Route path="issues" element={<IssuesPage />} />
          </Route>
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
