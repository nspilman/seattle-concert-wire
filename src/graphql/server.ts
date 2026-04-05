import { createServer, type Server } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, extname } from "node:path";
import { createYoga } from "graphql-yoga";
import { schema, type GraphQLContext } from "./schema";
import type { Database } from "../db/client";
import { createLogger, elapsed } from "../utils/logger";
import { graphqlDuration, tracer } from "../utils/telemetry";
import { SpanStatusCode } from "@opentelemetry/api";

const logger = createLogger("graphql");

const isProd = process.env.NODE_ENV === "production";

export function createGraphQLServer(db: Database, port = 4000): Server {
  const allowedOrigins = process.env.CORS_ALLOWED_ORIGINS?.split(",") ?? (isProd ? [] : ["*"]);

  const yoga = createYoga<GraphQLContext>({
    schema,
    context: () => ({ db }),
    graphiql: !isProd,
    // Disable introspection in production unless explicitly enabled
    ...(isProd && !process.env.GRAPHQL_INTROSPECTION ? { maskedErrors: true } : {}),
    cors: {
      origin: allowedOrigins.length === 1 && allowedOrigins[0] === "*" ? "*" : allowedOrigins,
      methods: ["POST", "GET", "OPTIONS"],
    },
    plugins: [
      {
        onRequest({ request }) {
          (request as any).__startTime = performance.now();
        },
        onParse({ params }: { params: any }) {
          // Extract operation name from the query for tracing
          const match = params.source?.toString().match(/(?:query|mutation)\s+(\w+)/);
          params.__operationName = match?.[1] ?? "anonymous";
        },
        onResultProcess({ request, result }) {
          const start = (request as any).__startTime;
          if (start) {
            const durationMs = elapsed(start);
            const hasErrors = result != null && typeof result === "object" && "errors" in result && Array.isArray((result as any).errors) && (result as any).errors.length > 0;

            // OTel span
            const span = tracer.startSpan("graphql.request", {
              attributes: {
                "graphql.method": request.method,
                "graphql.duration_ms": durationMs,
                "graphql.has_errors": hasErrors,
              },
            });
            span.setStatus({ code: hasErrors ? SpanStatusCode.ERROR : SpanStatusCode.OK });
            span.end();

            // Metric
            graphqlDuration.record(durationMs, {
              method: request.method,
              status: hasErrors ? "error" : "ok",
            });

            // Log (skip introspection noise)
            logger.info(
              { durationMs, method: request.method, hasErrors },
              "GraphQL request"
            );
          }
        },
      },
    ],
  });

  // ── Static file serving for production SPA ──
  const MIME_TYPES: Record<string, string> = {
    ".html": "text/html",
    ".js": "application/javascript",
    ".css": "text/css",
    ".json": "application/json",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
  };

  const webDistDir = join(process.cwd(), "web", "dist");
  const hasStaticFiles = existsSync(join(webDistDir, "index.html"));

  if (hasStaticFiles) {
    logger.info({ dir: webDistDir }, "Serving static frontend");
  }

  const server = createServer((req, res) => {
    const url = req.url?.split("?")[0] ?? "/";

    // Health check endpoint
    if (url === "/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", uptime: process.uptime() }));
      return;
    }

    // GraphQL endpoint
    if (url === "/graphql") {
      yoga(req, res);
      return;
    }

    // Static file serving (production SPA)
    if (hasStaticFiles) {
      let filePath = join(webDistDir, url === "/" ? "index.html" : url);

      // If file exists, serve it
      if (existsSync(filePath) && statSync(filePath).isFile()) {
        const ext = extname(filePath);
        const contentType = MIME_TYPES[ext] || "application/octet-stream";
        const content = readFileSync(filePath);
        res.writeHead(200, { "Content-Type": contentType });
        res.end(content);
        return;
      }

      // SPA fallback: serve index.html for client-side routes
      const indexPath = join(webDistDir, "index.html");
      if (existsSync(indexPath)) {
        const content = readFileSync(indexPath);
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(content);
        return;
      }
    }

    // Fallback: send to yoga (handles GraphQL + GraphiQL)
    yoga(req, res);
  });

  server.listen(port, () => {
    logger.info(
      { port, graphiql: !isProd ? `http://localhost:${port}/graphql` : "disabled", health: `/health` },
      "GraphQL server running"
    );
  });

  // ── Graceful shutdown ──
  const shutdown = (signal: string) => {
    logger.info({ signal }, "Shutting down gracefully");
    server.close(() => {
      logger.info("Server closed");
      process.exit(0);
    });
    // Force exit after 10s if connections don't drain
    setTimeout(() => {
      logger.warn("Forcing shutdown after timeout");
      process.exit(1);
    }, 10_000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  return server;
}
