import { Link } from "react-router-dom";

interface EventCardProps {
  event: {
    id: number;
    title: string;
    eventDate: string;
    startTime?: string | null;
    eventUrl?: string | null;
    imageUrl?: string | null;
    venue?: { name: string; slug: string; city: string } | null;
    artists?: Array<{ name: string; slug: string }>;
  };
}


function formatTime(timeStr: string): string {
  const d = new Date(timeStr);
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function isToday(dateStr: string): boolean {
  return dateStr === new Date().toISOString().slice(0, 10);
}

function isTomorrow(dateStr: string): boolean {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  return dateStr === tomorrow.toISOString().slice(0, 10);
}

export function EventCard({ event }: EventCardProps) {
  const today = isToday(event.eventDate);
  const tomorrow = isTomorrow(event.eventDate);

  return (
    <div
      className={`group border rounded-xl overflow-hidden transition-all duration-200 bg-gray-900/50 hover:bg-gray-900/80 ${
        today
          ? "border-purple-500/40 ring-1 ring-purple-500/20"
          : "border-gray-800 hover:border-gray-700"
      }`}
    >
      <div className="flex">
        {/* Date column */}
        <div
          className={`w-16 sm:w-20 shrink-0 flex flex-col items-center justify-center py-3 ${
            today
              ? "bg-purple-600/15"
              : "bg-gray-800/50"
          }`}
        >
          {today ? (
            <span className="text-[10px] font-bold uppercase tracking-wider text-purple-400">
              Today
            </span>
          ) : tomorrow ? (
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
              Tomorrow
            </span>
          ) : (
            <>
              <span className="text-[10px] uppercase tracking-wider text-gray-500">
                {new Date(event.eventDate + "T12:00:00").toLocaleDateString("en-US", { weekday: "short" })}
              </span>
            </>
          )}
          <span className={`text-lg font-bold ${today ? "text-purple-300" : "text-gray-300"}`}>
            {new Date(event.eventDate + "T12:00:00").getDate()}
          </span>
          <span className="text-[10px] uppercase text-gray-500">
            {new Date(event.eventDate + "T12:00:00").toLocaleDateString("en-US", { month: "short" })}
          </span>
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0 p-3 sm:p-4 flex justify-between items-start gap-3">
          <div className="flex-1 min-w-0">
            <Link
              to={`/events/${event.id}`}
              className="text-white font-semibold hover:text-purple-400 transition-colors text-sm sm:text-base leading-tight"
            >
              {event.title}
            </Link>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400">
              {event.startTime && (
                <span className="flex items-center gap-1">
                  <svg className="w-3 h-3 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 6v6l4 2" />
                  </svg>
                  {formatTime(event.startTime)}
                </span>
              )}
              {event.venue && (
                <Link
                  to={`/venues/${event.venue.slug}`}
                  className="flex items-center gap-1 text-gray-300 hover:text-purple-400 transition-colors"
                >
                  <svg className="w-3 h-3 opacity-50" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                    <path d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                  {event.venue.name}
                </Link>
              )}
            </div>

            {event.artists && event.artists.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {event.artists.slice(0, 5).map((artist) => (
                  <Link
                    key={artist.slug}
                    to={`/artists/${artist.slug}`}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-gray-800/80 text-gray-400 hover:bg-purple-900/40 hover:text-purple-300 transition-colors border border-gray-700/50"
                  >
                    {artist.name}
                  </Link>
                ))}
                {event.artists.length > 5 && (
                  <span className="text-[11px] px-2 py-0.5 text-gray-600">
                    +{event.artists.length - 5} more
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Ticket button */}
          {event.eventUrl && (
            <a
              href={event.eventUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 active:bg-purple-700 text-white shrink-0 transition-all font-medium shadow-sm shadow-purple-900/30"
            >
              Tickets
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
