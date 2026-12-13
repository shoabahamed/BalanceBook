import * as emailService from "../services/email.service.ts";
import { getUser } from "../utils/getUser.ts";

import type { NextFunction, Request, Response } from "express";
import { db } from "../db/index.ts";
import { accounts } from "../db/schema/account.schema.ts";
import { asc, eq, inArray, or } from "drizzle-orm";
import { Transaction, transactions } from "../db/schema/transaction.schema.ts";
import { getBalance } from "../services/ledger.service.ts";
import { ledgerEntries } from "../db/schema/ledger.schema.ts";
import type {
  CreateTransactionBody,
  InitialFundsBody,
} from "../validators/transaction.validator.ts";
import { AppError } from "../utils/AppError.ts";


async function createTransaction(req: Request, res: Response) {
  const user = getUser(req);

  const { fromAccount, toAccount, amount, idempotencyKey } =
    req.body as CreateTransactionBody;

    const result = await db.transaction(async (tx) => {
            
      // 1. Lock BOTH account rows in sorted ID order (prevents double-spend & deadlocks)
      // basically it means if two person tries to access the below select command at the same time only one can access it as it becomes locked until the transaction fully finishes. same thing happens in normal update and delete operation where only one person can do the change at a time others must wait. person here is just analogy. person could be transaction or standalone query.
      // without for(update) two transaction can read at the same time 
      // sorting is done to prevent deadlock with createInitialFundsTransaction. It prevent deadlock with resource ordering
      const lockedAccounts = await tx
      .select()
      .from(accounts)
      .where(inArray(accounts.id, [fromAccount, toAccount]))
      .orderBy(asc(accounts.id))
      .for("update") // for(update) is the reason select query has been locked

   const fromUserAccount = lockedAccounts.find((a) => a.id === fromAccount);
    const toUserAccount = lockedAccounts.find((a) => a.id === toAccount);

    if (!fromUserAccount || !toUserAccount) {
      throw new AppError("Invalid fromAccount or toAccount", 400);
    }

    if (fromUserAccount.userId !== user.id) {
      throw new AppError("Forbidden", 403);
    }

     // 2. Check idempotency key INSIDE the transaction (safe against simultaneous retries too!)
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existing) {
      if (existing.fromAccountId !== fromAccount) {
          throw new AppError("Idempotency key already used for another account", 409);
  }
      if (existing.status === "COMPLETED") {
        return {
          status: 200 as const,
          message: "Transaction already processed",
          transaction: existing,
        };
      }
      if (existing.status === "PENDING") {
        return {
          status: 200 as const,
          message: "Transaction is processing",
        };
      }
      if (existing.status === "FAILED") {
        throw new AppError("Transaction failed", 500);
      }
      if (existing.status === "REVERSED") {
        throw new AppError("Transaction was reversed. Please retry", 500);
      }
    }

    
    // 3. Check account status & currency while rows are locked
    if (
      fromUserAccount.status !== "ACTIVE" ||
      toUserAccount.status !== "ACTIVE"
    ) {
      throw new AppError("Both fromAccount and toAccount must be active", 400);
    }

    if (fromUserAccount.currency !== toUserAccount.currency) {
      throw new AppError("Account currencies must match", 400);
    }


     // 4. Check balance using `tx` (inside the lock!) without the lock would suffer from check then act(TOCTOU) bug
    const balance = await getBalance(fromUserAccount.id, tx);

    if (balance < amount) {
      throw new AppError(
        `Insufficient balance. Current balance is ${balance}. Requested amount is ${amount}`,
        400,
      );
    }
   // 5. Create transaction + ledger entries
    const [created] = await tx
      .insert(transactions)
      .values({
        fromAccountId: fromAccount,
        toAccountId: toAccount,
        amount,
        idempotencyKey,
        status: "PENDING",
      })
      .returning();

    await tx.insert(ledgerEntries).values([
      {
        accountId: fromAccount,
        amount,
        transactionId: created.id,
        type: "DEBIT",
      },
      {
        accountId: toAccount,
        amount,
        transactionId: created.id,
        type: "CREDIT",
      },
    ]);

    const [completed] = await tx
      .update(transactions)
      .set({ status: "COMPLETED" })
      .where(eq(transactions.id, created.id))
      .returning();

        return {
  status: 201 as const,
  message: "Transaction completed successfully",
  transaction: completed,
};
    })


    // await emailService.sendTransactionEmail(
    //   req.user.email,
    //   req.user.name,
    //   amount,
    //   toAccount,
    // );
 
return res.status(result.status).json({
  message: result.message,
  ...(result.transaction && { transaction: result.transaction }),
});
}

async function createInitialFundsTransaction(req: Request, res: Response) {
      const user = getUser(req);

 const { toAccount, amount, idempotencyKey } =
  req.body as InitialFundsBody;
  
  const result = await db.transaction(async (tx) => {
  // 1. Lock both the system account and target account in sorted ID order

    const lockedAccounts = await tx
      .select()
      .from(accounts)
      .where(or(eq(accounts.id, toAccount), eq(accounts.userId, user.id)))
      .orderBy(asc(accounts.id))
      .for("update");

    const fromUserAccount = lockedAccounts.find((a) => a.userId === user.id);
    const toUserAccount = lockedAccounts.find((a) => a.id === toAccount);

    if (!fromUserAccount) {
      throw new AppError("System user has no account", 400);
    }

    if (!toUserAccount) {
      throw new AppError("Invalid toAccount", 400);
    }

    // Zod couldn't check this because fromAccount comes from user.id, not req.body
    if (fromUserAccount.id === toUserAccount.id) {
      throw new AppError("fromAccount and toAccount must be different", 400);
    }

    // 2. Check idempotency key inside the lock
    const [existing] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.idempotencyKey, idempotencyKey))
      .limit(1);

    if (existing) {
      if (existing.fromAccountId !== fromUserAccount.id) {
        throw new AppError("Idempotency key already used for another account", 409);
      }

      if (existing.status === "COMPLETED") {
        return {
          status: 200 as const,
          message: "Transaction already processed",
          transaction: existing,
        };
      }
      if (existing.status === "PENDING") {
        return {
          status: 200 as const,
          message: "Transaction is processing",
        };
      }
      if (existing.status === "FAILED") {
        throw new AppError("Transaction failed", 500);
      }
      if (existing.status === "REVERSED") {
        throw new AppError("Transaction was reversed. Please retry", 500);
      }
    }

    // 3. Check account status & currency
    if (
      fromUserAccount.status !== "ACTIVE" ||
      toUserAccount.status !== "ACTIVE"
    ) {
      throw new AppError("Both fromAccount and toAccount must be active", 400);
    }

    if (fromUserAccount.currency !== toUserAccount.currency) {
      throw new AppError("Account currencies must match", 400);
    }

    // 4. Create transaction + debit/credit ledger entries
    // (No balance check here: system account funds the ledger by design)
    const [created] = await tx
      .insert(transactions)
      .values({
        fromAccountId: fromUserAccount.id,
        toAccountId: toAccount,
        amount,
        idempotencyKey,
        status: "PENDING",
      })
      .returning();

    await tx.insert(ledgerEntries).values([
      {
        accountId: fromUserAccount.id,
        amount,
        transactionId: created.id,
        type: "DEBIT",
      },
      {
        accountId: toAccount,
        amount,
        transactionId: created.id,
        type: "CREDIT",
      },
    ]);

    const [completed] = await tx
      .update(transactions)
      .set({ status: "COMPLETED" })
      .where(eq(transactions.id, created.id))
      .returning();

    return {
      status: 201 as const,
      message: "Initial fund transaction completed successfully",
      transaction: completed,
    };
  });

  return res.status(result.status).json({
    message: result.message,
    ...(result.transaction && { transaction: result.transaction }),
  });

}

export { createTransaction, createInitialFundsTransaction };