import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { config } from "dotenv";
import * as schema from "./schema";

if (!process.env.DATABASE_URL) {
  config({ path: ".env.local" });
  config({ path: ".env" });
}

declare global {
  var __aegisDb: PostgresJsDatabase<typeof schema> | undefined;
}

export function resolveDbPoolMax(
  source: Record<string, string | undefined> = process.env
): number {
  const isServerless =
    source.VERCEL === "1" ||
    Boolean(source.VERCEL_ENV) ||
    source.NETLIFY === "true" ||
    Boolean(source.AWS_LAMBDA_FUNCTION_NAME);
  return isServerless ? 3 : 25;
}

function createDbClient() {
  const conn = process.env.DATABASE_URL || "";
  if (!conn) {
    const fallbackClient = postgres(
      "postgres://postgres:postgres@localhost:5432/placeholder",
      {
        max: 1,
        connect_timeout: 1,
        prepare: false,
        idle_timeout: 1,
      }
    );
    return drizzle(fallbackClient, { schema });
  }

  const isLocal = conn.includes("localhost") || conn.includes("127.0.0.1");
  const queryClient = postgres(conn, {
    prepare: false,
    ssl: isLocal ? false : "require",
    max: resolveDbPoolMax(),
    idle_timeout: 20,
    max_lifetime: 60 * 30,
    connect_timeout: 10,
    fetch_types: false,
  });

  return drizzle(queryClient, { schema });
}

export const db = global.__aegisDb ?? createDbClient();

if (process.env.NODE_ENV !== "production") {
  global.__aegisDb = db;
}

export * from "./schema";
