import { NewUser, users } from "../src/db/schema/user.schema.ts";
import {
  Account,
  accounts,
  NewAccount,
} from "../src/db/schema/account.schema.ts";
import { transactions } from "../src/db/schema/transaction.schema.ts";
import { ledgerEntries } from "../src/db/schema/ledger.schema.ts";
import { revokedTokens } from "../src/db/schema/revoke-token.schema.ts";
import { PgTable } from "drizzle-orm/pg-core";
import { env } from "../src/config/env.ts";
import { eq, sql } from "drizzle-orm";
import { db } from "../src/db/index.ts";
import request from "supertest";
import app from "../src/app.ts";
import { randomUUID } from "node:crypto";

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

  return { userId: res.body.user.id, tokenCookie };
};

export const createAccount = async (tokenCookie: string) => {
  const res = await request(app)
    .post("/api/accounts")
    .set("Cookie", [tokenCookie])
    .expect(201);

  return res.body.account as Account;
};

export const updateToSystemUser = async (userId: string) => {
  await db.update(users).set({ systemUser: true }).where(eq(users.id, userId));
};

export const getTotalLedgerBalance = async () => {
  const [row] = await db
    .select({
      net: sql`coalesce(sum(case when ${ledgerEntries.type} = 'CREDIT' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)`.mapWith(
        Number,
      ),
    })
    .from(ledgerEntries);

  return row.net; // 0 when debits equal credits
};

export const getUserAccountLedgerBalance = async (accountId: string) => {
  const [row] = await db
    .select({
      net: sql`coalesce(sum(case when ${ledgerEntries.type} = 'CREDIT' then ${ledgerEntries.amount} else -${ledgerEntries.amount} end), 0)`.mapWith(
        Number,
      ),
    })
    .from(ledgerEntries)
    .where(eq(ledgerEntries.accountId, accountId));

  return row.net; // 0 when debits equal credits
};

export const sendInitialFund = async (
  toAccountId: string,
  amount: number,
  tokenCookie: string,
) => {
  await request(app)
    .post("/api/transactions/system/initial-funds")
    .set("Cookie", [tokenCookie])
    .send({
      toAccount: toAccountId,
      amount: amount,
      idempotencyKey: randomUUID(),
    })
    .expect(201);
};
