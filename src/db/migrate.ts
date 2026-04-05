import { migrate } from "drizzle-orm/libsql/migrator";
import { loadConfig } from "../utils/config";
import { createDb } from "./client";
import { createLogger } from "../utils/logger";

const logger = createLogger("migrate");

async function main() {
  const config = loadConfig();
  const { db, close } = createDb({
    url: config.turso.databaseUrl,
    authToken: config.turso.authToken,
  });

  logger.info("Running migrations...");
  await migrate(db, { migrationsFolder: "./src/db/migrations" });
  logger.info("Migrations complete.");

  close();
}

main().catch((err) => {
  logger.error(err, "Migration failed");
  process.exit(1);
});
