import { NewUser, users } from "../src/db/schema/user.schema.ts";
import { accounts } from "../src/db/schema/account.schema.ts";
import { transactions } from "../src/db/schema/transaction.schema.ts";
import { ledgerEntries } from "../src/db/schema/ledger.schema.ts";
import { revokedTokens } from "../src/db/schema/revoke-token.schema.ts";
import { PgTable } from "drizzle-orm/pg-core";
import { env } from "../src/config/env.ts";
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db/index.ts";
import request from "supertest";
import app from "../src/app.ts";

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

export const createUser = async (user: NewUser) => {
  const res = await request(app)
    .post("/api/auth/register")
    .send(user)
    .expect(201);

  const setCookie = res.headers["set-cookie"] as unknown as string[];

  const tokenCookie = setCookie
    .find((c) => c.startsWith("token="))!
    .split(";")[0];

  const [row] = await db
    .select()
    .from(users)
    .where(eq(users.email, user.email));

  return { userId: row.id, tokenCookie };
};

export const createAccount = async (tokenCookie: string) => {
  const res = await request(app)
    .post("/api/account")
    .set("Cookie", [tokenCookie])
    .expect(201);

  return res.body.account.id as string;
};

export const updateToSystemUser = async (userId: string) => {
  await db.update(users).set({ systemUser: true }).where(eq(users.id, userId));
};
