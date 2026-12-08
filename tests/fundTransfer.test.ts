import { test, expect, describe, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.ts";
import {
  createAccount,
  createUser,
  getLedgerBalance,
  truncateAll,
  updateToSystemUser,
} from "./helpers.ts";
import { randomUUID } from "node:crypto";
import { db } from "../src/db/index.ts";
import { ledgerEntries } from "../src/db/schema/ledger.schema.ts";
import { and, eq } from "drizzle-orm";

const UserA = {
  email: "userA@gmail.com",
  name: "userA",
  password: "123456",
};

const SystemUser = {
  email: "system@gmail.com",
  name: "system",
  password: "1234",
};

describe("POST api/system/initial-funds", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  test("transferring initial funds to a user", async () => {
    console.log("1. creating system user");
    const systemUser = await createUser(SystemUser);
    console.log("   system user id:", systemUser.userId);

    console.log("2. promoting to system user");
    await updateToSystemUser(systemUser.userId);

    console.log("3. creating system user's account");
    const systemUserAccount = await createAccount(systemUser.tokenCookie);
    console.log("   system account id:", systemUserAccount);

    console.log("4. creating user A");
    const userA = await createUser(UserA);
    console.log("   user A id:", userA.userId);

    console.log("5. creating user A's account");
    const userAAccount = await createAccount(userA.tokenCookie);
    console.log("   user A account id:", userAAccount);

    console.log("6. sending initial funds");
    const res = await request(app)
      .post("/api/transactions/system/initial-funds")
      .set("Cookie", [systemUser.tokenCookie])
      .send({
        toAccount: userAAccount,
        amount: 5000,
        idempotencyKey: randomUUID(),
      });
    console.log("   status:", res.statusCode);
    console.log("   body:", res.body);

    expect(res.statusCode).toBe(201);

    const [debitEntry] = await db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.transactionId, res.body.transaction.id),
          eq(ledgerEntries.accountId, systemUserAccount),
          eq(ledgerEntries.type, "DEBIT"),
        ),
      );

    const [creditEntry] = await db
      .select()
      .from(ledgerEntries)
      .where(
        and(
          eq(ledgerEntries.transactionId, res.body.transaction.id),
          eq(ledgerEntries.accountId, userAAccount),
          eq(ledgerEntries.type, "CREDIT"),
        ),
      );

    // check if transfer amount is correct
    expect(debitEntry.amount).toBe(5000);
    // check if debit and credit amount just for this transaction was correct
    expect(-debitEntry.amount + creditEntry.amount).toBe(0);

    // checking global transaction invariance
    const totalLedgerBalance = await getLedgerBalance();
    expect(totalLedgerBalance).toBe(0);
  });
});
