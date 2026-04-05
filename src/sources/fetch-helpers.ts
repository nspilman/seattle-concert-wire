/**
 * Shared fetch utilities for source adapters.
 *
 * Extracts the common HTTP boilerplate (headers, timeout, User-Agent,
 * error handling) so adapters focus on parsing and normalizing.
 */
import axios from "axios";
import type { FetchResult } from "./types";
import { createLogger, elapsed } from "../utils/logger";
import { withSpan, fetchDuration, fetchResponseSize, fetchErrors } from "../utils/telemetry";

const logger = createLogger("fetch");

const DEFAULT_TIMEOUT = 30_000;
const DEFAULT_RETRIES = 3;
const USER_AGENT = "Mozilla/5.0 (compatible; VenueShowScraper/1.0)";

/**
 * Retry wrapper with exponential backoff.
 * Retries on network errors and 5xx status codes.
 */
async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { retries: number; label: string }
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= opts.retries; attempt++) {
    try {
      return await fn();
    } catch (err: any) {
      lastErr = err;
      const status = err?.response?.status;
      const isRetryable =
        !status || // network error (no response)
        status >= 500 || // server error
        status === 429; // rate limited

      if (!isRetryable || attempt === opts.retries) {
        throw err;
      }

      const delayMs = Math.min(1000 * 2 ** attempt, 10_000);
      logger.warn(
        { attempt: attempt + 1, maxRetries: opts.retries, delayMs, status, label: opts.label },
        "Fetch failed, retrying"
      );
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastErr;
}

export interface FetchHtmlOptions {
  url: string;
  /** Extra headers beyond the defaults */
  headers?: Record<string, string>;
  timeout?: number;
}

export interface FetchJsonOptions {
  url: string;
  params?: Record<string, string | number>;
  headers?: Record<string, string>;
  timeout?: number;
}

/**
 * Fetch an HTML page and return an html FetchResult.
 * Handles User-Agent, Accept headers, timeout, and error logging.
 */
export async function fetchHtml(opts: FetchHtmlOptions): Promise<FetchResult> {
  return withSpan("http.fetch", { "http.url": opts.url, "http.content_type": "html" }, async (span) => {
    const t = performance.now();
    logger.debug({ url: opts.url }, "Fetching HTML");

    try {
      const resp = await withRetry(
        () => axios.get(opts.url, {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "text/html",
            ...opts.headers,
          },
          timeout: opts.timeout ?? DEFAULT_TIMEOUT,
        }),
        { retries: DEFAULT_RETRIES, label: opts.url }
      );

      const body = resp.data as string;
      const duration = elapsed(t);

      span.setAttribute("http.status_code", resp.status);
      span.setAttribute("http.response_bytes", body.length);

      fetchDuration.record(duration, { url_host: new URL(opts.url).hostname, content_type: "html" });
      fetchResponseSize.record(body.length, { url_host: new URL(opts.url).hostname });

      logger.info(
        { url: opts.url, status: resp.status, bytes: body.length, durationMs: duration },
        "HTML fetch complete"
      );

      return {
        kind: "html" as const,
        body,
        url: opts.url,
        fetchedAt: new Date(),
      };
    } catch (err) {
      fetchErrors.add(1, { url_host: new URL(opts.url).hostname, content_type: "html" });
      throw err;
    }
  });
}

/**
 * Fetch a JSON API endpoint and return a json FetchResult.
 * Handles User-Agent, Accept headers, query params, timeout, and error logging.
 */
export async function fetchJson(opts: FetchJsonOptions): Promise<FetchResult> {
  return withSpan("http.fetch", { "http.url": opts.url, "http.content_type": "json" }, async (span) => {
    const t = performance.now();
    logger.debug({ url: opts.url, params: opts.params }, "Fetching JSON");

    try {
      const resp = await withRetry(
        () => axios.get(opts.url, {
          params: opts.params,
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "application/json",
            ...opts.headers,
          },
          timeout: opts.timeout ?? DEFAULT_TIMEOUT,
        }),
        { retries: DEFAULT_RETRIES, label: opts.url }
      );

      const size = JSON.stringify(resp.data).length;
      const duration = elapsed(t);

      span.setAttribute("http.status_code", resp.status);
      span.setAttribute("http.response_bytes", size);

      fetchDuration.record(duration, { url_host: new URL(opts.url).hostname, content_type: "json" });
      fetchResponseSize.record(size, { url_host: new URL(opts.url).hostname });

      logger.info(
        { url: opts.url, status: resp.status, bytes: size, durationMs: duration },
        "JSON fetch complete"
      );

      return {
        kind: "json" as const,
        data: resp.data,
        url: opts.url,
        fetchedAt: new Date(),
      };
    } catch (err) {
      fetchErrors.add(1, { url_host: new URL(opts.url).hostname, content_type: "json" });
      throw err;
    }
  });
}

/**
 * Fetch multiple URLs concurrently and combine their HTML bodies.
 * Useful for venue adapters that need to hit multiple venue pages.
 * Failed fetches are logged and skipped (not fatal).
 */
export async function fetchHtmlMultiple(
  urls: string[],
  opts: Omit<FetchHtmlOptions, "url"> = {}
): Promise<FetchResult> {
  return withSpan("http.fetch_multiple", { "http.url_count": urls.length }, async (span) => {
    const t = performance.now();
    const results = await Promise.allSettled(
      urls.map((url) => fetchHtml({ ...opts, url }))
    );

    const bodies: string[] = [];
    let succeeded = 0;
    let failed = 0;

    for (const [i, result] of results.entries()) {
      if (result.status === "fulfilled" && result.value.kind === "html") {
        bodies.push(result.value.body);
        succeeded++;
      } else {
        const reason = result.status === "rejected" ? result.reason : "unexpected result kind";
        logger.warn({ url: urls[i], err: reason }, "Failed to fetch venue page, skipping");
        failed++;
      }
    }

    span.setAttribute("http.succeeded", succeeded);
    span.setAttribute("http.failed", failed);

    logger.info(
      { urlCount: urls.length, succeeded, failed, durationMs: elapsed(t) },
      "Multi-fetch complete"
    );

    return {
      kind: "html" as const,
      body: bodies.join("\n<!-- PAGE_BREAK -->\n"),
      url: urls.join(", "),
      fetchedAt: new Date(),
    };
  });
}
