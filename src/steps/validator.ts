import type { NormalizedEvent } from "../sources/types";

// ──── Types ────

export type ValidationSeverity = "warning" | "error";

export interface ValidationIssue {
  rule: string;
  field: string;
  severity: ValidationSeverity;
  message: string;
  eventTitle: string;
  value?: string;
}

export interface ValidationResult {
  passed: NormalizedEvent[];
  dropped: NormalizedEvent[];
  warnings: number;
  errors: number;
  issues: ValidationIssue[];
}

// ──── Rules ────

interface ValidationRule {
  id: string;
  field: string;
  severity: ValidationSeverity;
  check: (event: NormalizedEvent) => string | null; // null = pass, string = issue message
}

const HTML_TAG_RE = /<(div|p|br|span|a |h[1-6]|ul|ol|li|table|img)\b/i;

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function monthsFromNow(n: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

const RULES: ValidationRule[] = [
  {
    id: "date-in-past",
    field: "eventDate",
    severity: "error",
    check: (e) =>
      e.eventDate < todayStr()
        ? `Event date ${e.eventDate} is in the past`
        : null,
  },
  {
    id: "date-too-far-future",
    field: "eventDate",
    severity: "warning",
    check: (e) =>
      e.eventDate > monthsFromNow(18)
        ? `Event date ${e.eventDate} is more than 18 months out`
        : null,
  },
  {
    id: "title-too-short",
    field: "title",
    severity: "error",
    check: (e) =>
      e.title.trim().length < 3
        ? `Title "${e.title}" is less than 3 characters`
        : null,
  },
  {
    id: "title-too-long",
    field: "title",
    severity: "warning",
    check: (e) =>
      e.title.length > 200
        ? `Title is ${e.title.length} characters (>${200})`
        : null,
  },
  {
    id: "title-has-html",
    field: "title",
    severity: "error",
    check: (e) =>
      HTML_TAG_RE.test(e.title)
        ? `Title contains HTML tags`
        : null,
  },
  {
    id: "url-malformed",
    field: "eventUrl",
    severity: "warning",
    check: (e) => {
      if (!e.eventUrl) return null;
      try {
        new URL(e.eventUrl);
        return null;
      } catch {
        return `Invalid URL: ${e.eventUrl}`;
      }
    },
  },
  {
    id: "duplicate-artists",
    field: "artists",
    severity: "warning",
    check: (e) => {
      const lower = e.artists.map((a) => a.toLowerCase().trim());
      const unique = new Set(lower);
      if (unique.size < lower.length) {
        const dupes = lower.filter((a, i) => lower.indexOf(a) !== i);
        return `Duplicate artist(s): ${[...new Set(dupes)].join(", ")}`;
      }
      return null;
    },
  },
  {
    id: "artist-all-numeric",
    field: "artists",
    severity: "error",
    check: (e) => {
      const numeric = e.artists.filter((a) => /^\d+$/.test(a.trim()));
      return numeric.length > 0
        ? `Numeric artist name(s): ${numeric.join(", ")}`
        : null;
    },
  },
  {
    id: "artist-matches-venue",
    field: "artists",
    severity: "warning",
    check: (e) => {
      const venueLower = e.venue.name.toLowerCase().trim();
      const matches = e.artists.filter(
        (a) => a.toLowerCase().trim() === venueLower
      );
      return matches.length > 0
        ? `Artist "${matches[0]}" matches venue name`
        : null;
    },
  },
];

// ──── Main Function ────

export function validateEvents(events: NormalizedEvent[]): ValidationResult {
  const passed: NormalizedEvent[] = [];
  const dropped: NormalizedEvent[] = [];
  const issues: ValidationIssue[] = [];
  let warnings = 0;
  let errors = 0;

  for (const event of events) {
    let hasError = false;

    for (const rule of RULES) {
      const message = rule.check(event);
      if (message) {
        issues.push({
          rule: rule.id,
          field: rule.field,
          severity: rule.severity,
          message,
          eventTitle: event.title,
          value:
            rule.field === "eventDate"
              ? event.eventDate
              : rule.field === "eventUrl"
                ? event.eventUrl
                : rule.field === "title"
                  ? event.title.slice(0, 100)
                  : undefined,
        });

        if (rule.severity === "error") {
          hasError = true;
          errors++;
        } else {
          warnings++;
        }
      }
    }

    if (hasError) {
      dropped.push(event);
    } else {
      passed.push(event);
    }
  }

  return { passed, dropped, warnings, errors, issues };
}

// Export for testing
export { RULES, HTML_TAG_RE };
