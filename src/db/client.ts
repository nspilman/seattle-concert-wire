import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import * as schema from "./schema";

export type Database = LibSQLDatabase<typeof schema>;

export interface DbConfig {
  url: string;
  authToken?: string;
}

export interface DbConnection {
  db: Database;
  close: () => void;
}

/**
 * Create a Drizzle database instance connected to Turso/libSQL.
 * Returns both the db and a close function — no module-level singleton.
 *
 * For production: pass TURSO_DATABASE_URL + TURSO_AUTH_TOKEN
 * For testing: pass { url: ":memory:" } or { url: "file:test.db" }
 */
export function createDb(config: DbConfig): DbConnection {
  const client = createClient({
    url: config.url,
    authToken: config.authToken,
  });
  const db = drizzle(client, { schema });

  return {
    db,
    close: () => client.close(),
  };
}
