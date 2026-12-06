import { users } from "../src/db/schema/user.schema.ts";
import { accounts } from "../src/db/schema/account.schema.ts";
import { transactions } from "../src/db/schema/transaction.schema.ts";
import { ledgerEntries } from "../src/db/schema/ledger.schema.ts";
import { revokedTokens } from "../src/db/schema/revoke-token.schema.ts";
import { PgTable } from "drizzle-orm/pg-core";
import { env } from "../src/config/env.ts";
import { sql } from "drizzle-orm";
import { db } from "../src/db/index.ts";

const tables: PgTable[] = [
  users,
  accounts,
  transactions,
  ledgerEntries,
  revokedTokens,
];

export const truncateAll = async () => {
  if (env.NODE_ENV !== "test" || env.DB_NAME !== "test_backend_ledger") {
    throw new Error("Run test only on test dataset");
  }
  await db.execute(
    sql`TRUNCATE TABLE ${sql.join(tables, sql`, `)} RESTART IDENTITY CASCADE`,
  );
  console.log("Removed all rows from tables");
};
