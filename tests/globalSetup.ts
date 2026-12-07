import { is, sql } from "drizzle-orm";
import { checkDbConnection, db } from "../src/db";
import { truncateAll } from "./helpers.ts";

export const setup = async () => {
  try {
    await checkDbConnection();
  } catch (err) {
    // console.error("❌ Database connection failed:", err);
    throw new Error(
      `Test database setup failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
};

export const teardown = async () => {
  try {
    // await truncateAll(); // clean up after all tests
  } catch (err) {
    // const message = err instanceof Error ? err.message : String(err)

    console.error("Cleanup failed:", err);
  } finally {
    db.$client.end();
  }
};
