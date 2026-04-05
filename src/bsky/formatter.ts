/**
 * Post formatters for Bluesky — turns event data into compelling post text.
 *
 * Bluesky limit: 300 characters (graphemes). All formatters respect this.
 */
import type { EventWithDetails, DiffResult } from "./diff";

const MAX_CHARS = 300;

// ──── Helpers ────

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return d.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

function formatTime(timeStr: string): string {
  const d = new Date(timeStr);
  return d.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

/** Truncate text to fit within charLimit, adding "…" if truncated */
function truncate(text: string, charLimit: number): string {
  if (text.length <= charLimit) return text;
  return text.slice(0, charLimit - 1) + "…";
}

// ──── Post Formatters ────

/**
 * Format a "just announced" post for a single new event.
 *
 * Example:
 * 🎸 Just announced: Jeff Tweedy
 * 📍 KEXP Studio — Wed, Apr 2
 * 🕐 12:00 PM
 *
 * kexp.org/events/kexp-events/jeff-tweedy-2026
 */
export function formatNewShowPost(event: EventWithDetails): string {
  const parts: string[] = [];

  // Headline
  const artistLine = event.artistNames.length > 0
    ? event.artistNames.slice(0, 3).join(", ")
    : event.title;
  parts.push(`🎸 Just announced: ${artistLine}`);

  // Venue + date
  parts.push(`📍 ${event.venueName} — ${formatDate(event.eventDate)}`);

  // Time
  if (event.startTime) {
    parts.push(`🕐 ${formatTime(event.startTime)}`);
  }

  // Link
  if (event.eventUrl) {
    parts.push("");
    parts.push(event.eventUrl);
  }

  const text = parts.join("\n");
  return truncate(text, MAX_CHARS);
}

/**
 * Format a "tonight in Seattle" digest post.
 * Groups events by venue for a compact listing.
 *
 * Example:
 * 🎵 Tonight in Seattle (5 shows)
 *
 * • Ratboys @ KEXP Studio (3pm)
 * • Souled American @ Tractor Tavern (8pm)
 * • DJ Shadow @ The Showbox (9pm)
 */
export function formatTodaysShowsPost(events: EventWithDetails[]): string[] {
  if (events.length === 0) return [];

  // Sort by start time
  const sorted = [...events].sort((a, b) => {
    if (!a.startTime && !b.startTime) return 0;
    if (!a.startTime) return 1;
    if (!b.startTime) return -1;
    return a.startTime.localeCompare(b.startTime);
  });

  const header = `🎵 Tonight in Seattle (${sorted.length} show${sorted.length !== 1 ? "s" : ""})\n`;

  // Build lines, splitting into multiple posts if needed
  const posts: string[] = [];
  let current = header;

  for (const event of sorted) {
    const artist = event.artistNames[0] ?? event.title;
    const time = event.startTime ? ` (${formatTime(event.startTime)})` : "";
    const line = `\n• ${truncate(artist, 40)} @ ${truncate(event.venueName, 25)}${time}`;

    if (current.length + line.length > MAX_CHARS) {
      posts.push(current.trim());
      current = `🎵 Tonight cont'd\n${line}`;
    } else {
      current += line;
    }
  }

  if (current.trim()) {
    posts.push(current.trim());
  }

  return posts;
}

/**
 * Format a cancellation post.
 *
 * Example:
 * ❌ Appears cancelled: Drug Church @ Neumos
 * Was scheduled for Sat, Apr 5
 *
 * This show is no longer listed by the venue.
 */
export function formatCancellationPost(event: EventWithDetails): string {
  const artist = event.artistNames[0] ?? event.title;
  const parts: string[] = [];

  parts.push(`❌ Appears cancelled: ${artist} @ ${event.venueName}`);
  parts.push(`Was scheduled for ${formatDate(event.eventDate)}`);
  parts.push("");
  parts.push("This show is no longer listed by the venue.");

  const text = parts.join("\n");
  return truncate(text, MAX_CHARS);
}

/**
 * Generate all posts from a diff result.
 * Returns posts in priority order: cancellations, new shows, today's digest.
 */
export function generatePosts(diff: DiffResult): Array<{
  text: string;
  postType: "new_show" | "todays_shows" | "cancellation";
  eventId?: number;
}> {
  const posts: Array<{ text: string; postType: "new_show" | "todays_shows" | "cancellation"; eventId?: number }> = [];

  // Cancellations first (most urgent)
  for (const event of diff.potentiallyCancelled) {
    posts.push({
      text: formatCancellationPost(event),
      postType: "cancellation",
      eventId: event.id,
    });
  }

  // New shows
  for (const event of diff.newlyAnnounced) {
    posts.push({
      text: formatNewShowPost(event),
      postType: "new_show",
      eventId: event.id,
    });
  }

  // Today's digest
  const todayPosts = formatTodaysShowsPost(diff.todaysShows);
  for (const text of todayPosts) {
    posts.push({
      text,
      postType: "todays_shows",
    });
  }

  return posts;
}
