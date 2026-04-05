/**
 * OpenTelemetry setup — traces, metrics, and log bridging.
 *
 * Exports to OTLP (Grafana Cloud / Tempo / Mimir / Loki compatible).
 *
 * Usage: import this file FIRST (before any other imports) in your entrypoint:
 *   import "./utils/telemetry";
 *
 * Configuration via env vars:
 *   OTEL_EXPORTER_OTLP_ENDPOINT  — e.g. https://otlp-gateway-prod-us-central-0.grafana.net/otlp
 *   OTEL_EXPORTER_OTLP_HEADERS   — e.g. Authorization=Basic <base64>
 *   OTEL_SERVICE_NAME             — defaults to "venue-scraper"
 *   OTEL_ENABLED                  — set to "false" to disable (default: enabled if endpoint is set)
 */

import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  ATTR_SERVICE_NAME,
  ATTR_SERVICE_VERSION,
} from "@opentelemetry/semantic-conventions";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { trace, metrics, SpanStatusCode } from "@opentelemetry/api";
import type { Span } from "@opentelemetry/api";

// ── Configuration ──────────────────────────────────────────────

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
const enabled =
  process.env.OTEL_ENABLED !== "false" && !!endpoint;

const serviceName = process.env.OTEL_SERVICE_NAME ?? "venue-scraper";

// ── SDK Init ───────────────────────────────────────────────────

let sdk: NodeSDK | undefined;

if (enabled) {
  const resource = resourceFromAttributes({
    [ATTR_SERVICE_NAME]: serviceName,
    [ATTR_SERVICE_VERSION]: "1.0.0",
    "deployment.environment": process.env.NODE_ENV ?? "development",
  });

  sdk = new NodeSDK({
    resource,
    traceExporter: new OTLPTraceExporter({ url: `${endpoint}/v1/traces` }),
    metricReader: new PeriodicExportingMetricReader({
      exporter: new OTLPMetricExporter({ url: `${endpoint}/v1/metrics` }),
      exportIntervalMillis: 15_000,
    }),
    instrumentations: [new HttpInstrumentation()],
  });

  sdk.start();

  // Graceful shutdown
  const shutdown = async () => {
    await sdk?.shutdown();
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

// ── Tracer & Meter ────────────────────────────────────────────

export const tracer = trace.getTracer(serviceName, "1.0.0");
const meter = metrics.getMeter(serviceName, "1.0.0");

// ── Metrics ───────────────────────────────────────────────────

/** Count of pipeline runs */
export const pipelineRunCounter = meter.createCounter("pipeline.runs", {
  description: "Total pipeline runs",
  unit: "1",
});

/** Duration of full pipeline runs */
export const pipelineRunDuration = meter.createHistogram("pipeline.duration", {
  description: "Pipeline run duration",
  unit: "ms",
});

/** Count of events processed per source */
export const eventsProcessed = meter.createCounter("pipeline.events.processed", {
  description: "Events processed by source",
  unit: "1",
});

/** Count of events created/updated/linked/skipped */
export const eventsStored = meter.createCounter("pipeline.events.stored", {
  description: "Events stored by outcome",
  unit: "1",
});

/** Duration of individual pipeline phases */
export const phaseDuration = meter.createHistogram("pipeline.phase.duration", {
  description: "Duration of each pipeline phase",
  unit: "ms",
});

/** HTTP fetch duration */
export const fetchDuration = meter.createHistogram("fetch.duration", {
  description: "HTTP fetch duration",
  unit: "ms",
});

/** HTTP fetch response size */
export const fetchResponseSize = meter.createHistogram("fetch.response.size", {
  description: "HTTP fetch response size",
  unit: "By",
});

/** Count of fetch errors */
export const fetchErrors = meter.createCounter("fetch.errors", {
  description: "HTTP fetch errors",
  unit: "1",
});

/** Count of store errors */
export const storeErrors = meter.createCounter("pipeline.store.errors", {
  description: "Store step errors",
  unit: "1",
});

/** GraphQL request duration */
export const graphqlDuration = meter.createHistogram("graphql.request.duration", {
  description: "GraphQL request duration",
  unit: "ms",
});

/** Source event count gauge (for health monitoring) */
export const sourceEventGauge = meter.createUpDownCounter("pipeline.source.events", {
  description: "Events returned by each source in the latest run",
  unit: "1",
});

// ── Span helpers ──────────────────────────────────────────────

/**
 * Run an async function inside a traced span.
 * Automatically records exceptions and sets error status.
 */
export async function withSpan<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: (span: Span) => Promise<T>
): Promise<T> {
  return tracer.startActiveSpan(name, { attributes }, async (span) => {
    try {
      const result = await fn(span);
      span.setStatus({ code: SpanStatusCode.OK });
      return result;
    } catch (err) {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: err instanceof Error ? err.message : String(err),
      });
      if (err instanceof Error) {
        span.recordException(err);
      }
      throw err;
    } finally {
      span.end();
    }
  });
}

/**
 * Synchronous version of withSpan.
 */
export function withSpanSync<T>(
  name: string,
  attributes: Record<string, string | number | boolean>,
  fn: (span: Span) => T
): T {
  const span = tracer.startSpan(name, { attributes });
  try {
    const result = fn(span);
    span.setStatus({ code: SpanStatusCode.OK });
    return result;
  } catch (err) {
    span.setStatus({
      code: SpanStatusCode.ERROR,
      message: err instanceof Error ? err.message : String(err),
    });
    if (err instanceof Error) {
      span.recordException(err);
    }
    throw err;
  } finally {
    span.end();
  }
}
