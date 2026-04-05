import dotenv from "dotenv";

dotenv.config();

export interface AppConfig {
  turso: {
    databaseUrl: string;
    authToken: string;
  };
  bandsintown: {
    appId: string;
  };
  ticketmaster: {
    apiKey: string;
  };
  logLevel: string;
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optionalEnv(name: string, fallback: string): string {
  return process.env[name] ?? fallback;
}

export function loadConfig(): AppConfig {
  return {
    turso: {
      databaseUrl: requireEnv("TURSO_DATABASE_URL"),
      authToken: requireEnv("TURSO_AUTH_TOKEN"),
    },
    bandsintown: {
      appId: optionalEnv("BANDSINTOWN_APP_ID", ""),
    },
    ticketmaster: {
      apiKey: optionalEnv("TICKETMASTER_API_KEY", ""),
    },
    logLevel: optionalEnv("LOG_LEVEL", "info"),
  };
}
