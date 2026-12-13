import { test, expect, describe, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.ts";
import {
  createAccount,
  createUser,
  getTotalLedgerBalance,
  getUserAccountLedgerBalance,
  sendInitialFund,
  truncateAll,
  updateToSystemUser,
} from "./helpers.ts";
import { randomUUID } from "node:crypto";
import { db } from "../src/db/index.ts";
import { ledgerEntries } from "../src/db/schema/ledger.schema.ts";
import { and, eq } from "drizzle-orm";
import { SystemUser, UserA, UserB, UserC } from "./fixtures/users.fixtures.ts";

describe("transactions", () => {
  beforeEach(async () => {
    await truncateAll();
  });
  describe("POST api/system/initial-funds", () => {
    test("transferring initial funds to a user", async () => {
      const systemUser = await createUser(SystemUser);

      await updateToSystemUser(systemUser.userId);

      const systemUserAccount = await createAccount(systemUser.tokenCookie);

      const userA = await createUser(UserA);

      const userAAccount = await createAccount(userA.tokenCookie);

      const res = await request(app)
        .post("/api/transactions/system/initial-funds")
        .set("Cookie", [systemUser.tokenCookie])
        .send({
          toAccount: userAAccount.id,
          amount: 5000,
          idempotencyKey: randomUUID(),
        });

      expect(res.statusCode).toBe(201);

      const systemAccountBalance = await getUserAccountLedgerBalance(
        systemUserAccount.id,
      );
      const userAAccountBalance = await getUserAccountLedgerBalance(
        userAAccount.id,
      );

      // check if debit transfer amount is correct by checking account balance
      expect(systemAccountBalance).toBe(-5000);
      // check if credit transfer amount is correct by checking account balance
      expect(userAAccountBalance).toBe(5000);

      // checking global transaction invariance
      const totalLedgerBalance = await getTotalLedgerBalance();
      expect(totalLedgerBalance).toBe(0);
    });
  });

  describe("POST api/transactions/", () => {
    test("transferring money from User A to User B", async () => {
      const systemUser = await createUser(SystemUser);

      await updateToSystemUser(systemUser.userId);

      const systemUserAccount = await createAccount(systemUser.tokenCookie);

      const userA = await createUser(UserA);

      const userAAccount = await createAccount(userA.tokenCookie);

      const userB = await createUser(UserB);

      const userBAccount = await createAccount(userB.tokenCookie);

      // send initial fund transfer to user A
      await sendInitialFund(userAAccount.id, 5000, systemUser.tokenCookie);

      // send money from user A to user B
      const res = await request(app)
        .post("/api/transactions/")
        .set("Cookie", [userA.tokenCookie])
        .send({
          fromAccount: userAAccount.id,
          toAccount: userBAccount.id,
          amount: 2000,
          idempotencyKey: randomUUID(),
        });

      expect(res.statusCode).toBe(201);

      const systemAccountBalance = await getUserAccountLedgerBalance(
        systemUserAccount.id,
      );
      const userAAccountBalance = await getUserAccountLedgerBalance(
        userAAccount.id,
      );
      const userBAccountBalance = await getUserAccountLedgerBalance(
        userBAccount.id,
      );

      // check if system Balance has been updated
      expect(systemAccountBalance).toBe(-5000);

      // check if remaining amount in user A is correct
      expect(userAAccountBalance).toBe(3000);

      // check if new amount in user B is correct
      expect(userBAccountBalance).toBe(2000);

      // checking global transaction invariance
      const totalLedgerBalance = await getTotalLedgerBalance();
      expect(totalLedgerBalance).toBe(0);
    });

    test(
      "transfereing money from User A to User B, C",
      { repeats: 15 },
      async () => {
        const systemUser = await createUser(SystemUser);

        await updateToSystemUser(systemUser.userId);

        const systemUserAccount = await createAccount(systemUser.tokenCookie);

        const userA = await createUser(UserA);

        const userAAccount = await createAccount(userA.tokenCookie);

        const userB = await createUser(UserB);

        const userBAccount = await createAccount(userB.tokenCookie);

        const userC = await createUser(UserC);

        const userCAccount = await createAccount(userC.tokenCookie);

        // send initial fund transfer to user A
        await sendInitialFund(userAAccount.id, 5000, systemUser.tokenCookie);

        // send money from user A to user B
        const sendToUserB = async () => {
          return request(app)
            .post("/api/transactions/")
            .set("Cookie", [userA.tokenCookie])
            .send({
              fromAccount: userAAccount.id,
              toAccount: userBAccount.id,
              amount: 3000,
              idempotencyKey: randomUUID(),
            });
        };

        const sendToUserC = async () => {
          return request(app)
            .post("/api/transactions/")
            .set("Cookie", [userA.tokenCookie])
            .send({
              fromAccount: userAAccount.id,
              toAccount: userCAccount.id,
              amount: 3000,
              idempotencyKey: randomUUID(),
            });
        };

        const shouldBGoFirst = Math.random() < 0.5;
        const [resB, resC] = shouldBGoFirst
          ? await Promise.all([sendToUserB(), sendToUserC()])
          : (await Promise.all([sendToUserC(), sendToUserB()])).reverse();

        // we should recieve one status code of 400 and one 201
        const statusCodes = [resB.statusCode, resC.statusCode].sort();
        expect(statusCodes).toEqual([201, 400]);

        const bSucceeded = resB.statusCode === 201;
        const cSucceeded = resC.statusCode === 201;

        console.log("B succeded: ", bSucceeded ? "Yes" : "No");

        const systemAccountBalance = await getUserAccountLedgerBalance(
          systemUserAccount.id,
        );

        const userAAccountBalance = await getUserAccountLedgerBalance(
          userAAccount.id,
        );

        const userBAccountBalance = await getUserAccountLedgerBalance(
          userBAccount.id,
        );

        const userCAccountBalance = await getUserAccountLedgerBalance(
          userCAccount.id,
        );

        // check if system Balance has been updated
        expect(systemAccountBalance).toBe(-5000);

        // check if remaining amount in user A is correct
        expect(userAAccountBalance).toBe(2000);

        // check if amount in user B is correct
        expect(userBAccountBalance).toBe(bSucceeded ? 3000 : 0);

        // check if amount in user C is correct
        expect(userCAccountBalance).toBe(cSucceeded ? 3000 : 0);

        // checking global transaction invariance
        const totalLedgerBalance = await getTotalLedgerBalance();
        expect(totalLedgerBalance).toBe(0);
      },
    );
  });
});
