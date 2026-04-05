import { useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useQuery } from "../hooks/useQuery";
import { EVENT_QUERY } from "../graphql";

interface ProvenanceRecord {
  fieldName: string;
  value: string | null;
  isWinner: boolean;
  source: { id: number; name: string; priority: number };
}

/** Nice labels for field names */
const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  startTime: "Start Time",
  eventUrl: "Event URL",
  description: "Description",
  imageUrl: "Image",
};

/** Fields in display order */
const FIELD_ORDER = ["title", "startTime", "eventUrl", "description", "imageUrl"];

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime(timeStr: string): string {
  const d = new Date(timeStr);
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Truncate long values for display */
function truncate(str: string, max = 80): string {
  if (str.length <= max) return str;
  return str.slice(0, max) + "…";
}

/** Render a provenance value preview depending on field type */
function ProvenanceValue({ fieldName, value }: { fieldName: string; value: string | null }) {
  if (!value) return <span className="text-gray-600 italic">not provided</span>;

  if (fieldName === "imageUrl") {
    return (
      <div className="flex items-center gap-2">
        <img
          src={value}
          alt=""
          className="w-8 h-8 rounded object-cover bg-gray-800"
          onError={(e) => {
            (e.target as HTMLImageElement).style.display = "none";
          }}
        />
        <span className="text-gray-400 text-xs break-all">{truncate(value, 50)}</span>
      </div>
    );
  }

  if (fieldName === "eventUrl") {
    return (
      <a
        href={value}
        target="_blank"
        rel="noopener noreferrer"
        className="text-purple-400 hover:text-purple-300 text-xs break-all"
      >
        {truncate(value, 60)}
      </a>
    );
  }

  if (fieldName === "startTime") {
    try {
      return <span>{formatTime(value)}</span>;
    } catch {
      return <span>{value}</span>;
    }
  }

  return <span>{truncate(value)}</span>;
}

/** The collapsible provenance panel for a single field */
function FieldProvenance({
  fieldName,
  records,
}: {
  fieldName: string;
  records: ProvenanceRecord[];
}) {
  const sourceCount = records.length;
  const hasMultiple = sourceCount > 1;

  return (
    <div className="py-2">
      <div className="flex items-start gap-3">
        {/* Source count indicator */}
        <div
          className={`mt-0.5 flex items-center justify-center w-5 h-5 rounded-full text-[10px] font-bold shrink-0 ${
            hasMultiple
              ? "bg-purple-500/20 text-purple-300 ring-1 ring-purple-500/40"
              : "bg-gray-800 text-gray-500"
          }`}
        >
          {sourceCount}
        </div>

        <div className="flex-1 min-w-0">
          {/* Field label */}
          <div className="text-xs font-medium text-gray-500 uppercase tracking-wider">
            {FIELD_LABELS[fieldName] ?? fieldName}
          </div>

          {/* Source entries */}
          <div className="mt-1 space-y-1.5">
            {records.map((r) => (
              <div
                key={r.source.id}
                className={`flex items-start gap-2 text-sm ${
                  r.isWinner ? "text-gray-200" : "text-gray-500"
                }`}
              >
                {/* Winner star or dot */}
                <span className="mt-0.5 shrink-0">
                  {r.isWinner ? (
                    <span className="text-amber-400" title="Active value">★</span>
                  ) : (
                    <span className="text-gray-600" title="Available alternative">·</span>
                  )}
                </span>

                {/* Source badge */}
                <span
                  className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded font-medium ${
                    r.isWinner
                      ? "bg-purple-500/20 text-purple-300"
                      : "bg-gray-800 text-gray-500"
                  }`}
                >
                  {r.source.name}
                  <span className="opacity-60 ml-0.5">p{r.source.priority}</span>
                </span>

                {/* Value */}
                <div className="min-w-0">
                  <ProvenanceValue fieldName={fieldName} value={r.value} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error } = useQuery(EVENT_QUERY, {
    id: parseInt(id!, 10),
  });
  const [provenanceOpen, setProvenanceOpen] = useState(false);

  if (loading) return <p className="text-gray-500">Loading...</p>;
  if (error) return <p className="text-red-400">Error: {error}</p>;
  if (!data?.event) return <p className="text-gray-500">Event not found.</p>;

  const event = data.event;
  const provenance: ProvenanceRecord[] = event.provenance ?? [];
  const sourceCount = new Set(provenance.map((p: ProvenanceRecord) => p.source.id)).size;

  // Group provenance by field in display order
  const provenanceByField = new Map<string, ProvenanceRecord[]>();
  for (const field of FIELD_ORDER) {
    const records = provenance.filter((p: ProvenanceRecord) => p.fieldName === field);
    if (records.length > 0) {
      provenanceByField.set(field, records);
    }
  }

  // Fields with data from multiple sources
  const multiSourceFields = [...provenanceByField.entries()].filter(
    ([, records]) => records.length > 1
  );

  return (
    <div>
      <Link
        to="/"
        className="text-sm text-gray-500 hover:text-gray-300 mb-4 inline-block"
      >
        ← Back to events
      </Link>

      {/* Hero section with image */}
      <div className="relative rounded-xl overflow-hidden mb-6">
        {event.imageUrl ? (
          <div className="relative">
            <img
              src={event.imageUrl}
              alt={event.title}
              className="w-full h-64 md:h-80 object-cover"
              onError={(e) => {
                (e.target as HTMLImageElement).parentElement!.classList.add("hidden");
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-gray-950 via-gray-950/40 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-6">
              <h1 className="text-3xl md:text-4xl font-bold text-white drop-shadow-lg">
                {event.title}
              </h1>
              <div className="flex flex-wrap gap-4 text-gray-300 mt-2">
                <span>📅 {formatDate(event.eventDate)}</span>
                {event.startTime && <span>🕐 {formatTime(event.startTime)}</span>}
              </div>
            </div>
          </div>
        ) : (
          <div className="bg-gray-900/50 border border-gray-800 rounded-xl p-6">
            <h1 className="text-3xl md:text-4xl font-bold text-white">
              {event.title}
            </h1>
            <div className="flex flex-wrap gap-4 text-gray-400 mt-2">
              <span>📅 {formatDate(event.eventDate)}</span>
              {event.startTime && <span>🕐 {formatTime(event.startTime)}</span>}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {/* Venue */}
        <div className="border border-gray-800 rounded-lg p-4 bg-gray-900/50">
          <h2 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-2">
            Venue
          </h2>
          <Link
            to={`/venues/${event.venue.slug}`}
            className="text-lg text-white hover:text-purple-400"
          >
            {event.venue.name}
          </Link>
          <p className="text-sm text-gray-400 mt-1">
            {event.venue.address && <span>{event.venue.address}, </span>}
            {event.venue.city}
          </p>
        </div>

        {/* Artists */}
        <div className="border border-gray-800 rounded-lg p-4 bg-gray-900/50">
          <h2 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-2">
            Artists
          </h2>
          <div className="flex flex-wrap gap-2">
            {event.artists.map((artist: any) => (
              <Link
                key={artist.slug}
                to={`/artists/${artist.slug}`}
                className="px-3 py-1 rounded-full bg-gray-800 text-gray-200 hover:bg-purple-900/50 hover:text-purple-300 transition-colors"
              >
                {artist.name}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {/* Description */}
      {event.description && (
        <div className="mt-6 border border-gray-800 rounded-lg p-4 bg-gray-900/50">
          <h2 className="text-sm font-medium text-gray-500 uppercase tracking-wider mb-2">
            Description
          </h2>
          <p className="text-gray-300">{event.description}</p>
        </div>
      )}

      {/* Links */}
      <div className="mt-6 flex flex-wrap gap-3">
        {event.eventUrl && (
          <a
            href={event.eventUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded bg-purple-600 hover:bg-purple-500 text-white text-sm transition-colors"
          >
            Get Tickets →
          </a>
        )}
      </div>

      {/* Provenance Panel */}
      {provenance.length > 0 && (
        <div className="mt-8 border border-gray-800 rounded-lg overflow-hidden">
          {/* Toggle header */}
          <button
            onClick={() => setProvenanceOpen(!provenanceOpen)}
            className="w-full flex items-center justify-between p-4 bg-gray-900/80 hover:bg-gray-900 transition-colors text-left"
          >
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-gray-300">
                Data Sources
              </span>
              <div className="flex items-center gap-1.5">
                {event.sources.map((s: any) => (
                  <span
                    key={s.id}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 font-medium"
                  >
                    {s.name}
                  </span>
                ))}
              </div>
              {multiSourceFields.length > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium">
                  {multiSourceFields.length} field{multiSourceFields.length > 1 ? "s" : ""} from
                  multiple sources
                </span>
              )}
            </div>
            <span
              className={`text-gray-500 transition-transform ${
                provenanceOpen ? "rotate-180" : ""
              }`}
            >
              ▾
            </span>
          </button>

          {/* Expandable content */}
          {provenanceOpen && (
            <div className="border-t border-gray-800 p-4 bg-gray-950/50">
              {sourceCount > 1 && (
                <p className="text-xs text-gray-500 mb-3">
                  ★ = active value on this event &nbsp;·&nbsp; · = alternative from
                  another source
                </p>
              )}

              <div className="divide-y divide-gray-800/50">
                {[...provenanceByField.entries()].map(([field, records]) => (
                  <FieldProvenance
                    key={field}
                    fieldName={field}
                    records={records}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
