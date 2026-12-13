import "dotenv/config";
import { drizzle } from "drizzle-orm/node-postgres";
import { env } from "../config/env.ts";
import { Pool } from "pg";

const pool = new Pool({ connectionString: env.DATABASE_URL, max: 10 });

export const db = drizzle({ client: pool });

export async function checkDbConnection() {
  const { rows } = await db.$client.query<{ name: string }>(
    "select current_database() as name",
  );
  console.log(
    `✅ Database connected: "${rows[0].name}" on port ${env.DB_PORT}`,
  );
}
