import pino from "pino";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Log file location. Set LOG_DIR to override.
 * Default: ./logs/
 *
 * Set LOG_FILE=false to disable file logging.
 */
const logDir = process.env.LOG_DIR ?? "./logs";
const logFileEnabled = process.env.LOG_FILE !== "false";

// Ensure log directory exists
if (logFileEnabled) {
  try {
    mkdirSync(logDir, { recursive: true });
  } catch {
    // ignore — will fall back to stdout only
  }
}

const logFilePath = join(logDir, "venue-scraper.log");

function buildTransport(): pino.TransportMultiOptions | pino.TransportSingleOptions | undefined {
  if (isDev && logFileEnabled) {
    // Dev: pretty to console + structured JSON to file
    return {
      targets: [
        {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "HH:MM:ss.l",
            ignore: "pid,hostname",
            messageFormat: "{component} ▸ {msg}",
          },
          level: process.env.LOG_LEVEL ?? "info",
        },
        {
          target: "pino/file",
          options: { destination: logFilePath, mkdir: true },
          level: process.env.LOG_LEVEL ?? "info",
        },
      ],
    };
  }

  if (isDev) {
    // Dev, file disabled: pretty to console only
    return {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "HH:MM:ss.l",
        ignore: "pid,hostname",
        messageFormat: "{component} ▸ {msg}",
      },
    };
  }

  if (logFileEnabled) {
    // Prod with file: JSON to stdout + JSON to file
    return {
      targets: [
        {
          target: "pino/file",
          options: { destination: 1 }, // stdout
          level: process.env.LOG_LEVEL ?? "info",
        },
        {
          target: "pino/file",
          options: { destination: logFilePath, mkdir: true },
          level: process.env.LOG_LEVEL ?? "info",
        },
      ],
    };
  }

  // Prod, no file: default pino JSON to stdout
  return undefined;
}

export const logger = pino({
  level: process.env.LOG_LEVEL ?? "info",
  transport: buildTransport(),
  ...(isDev ? {} : { timestamp: pino.stdTimeFunctions.isoTime }),
});

/** Create a child logger scoped to a specific component */
export function createLogger(component: string) {
  return logger.child({ component });
}

/** Generate a unique run ID for correlating logs across a pipeline run */
export function generateRunId(): string {
  return randomUUID().slice(0, 8);
}

/** Measure duration in ms since a start time (from performance.now()) */
export function elapsed(startMs: number): number {
  return Math.round(performance.now() - startMs);
}
