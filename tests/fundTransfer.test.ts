import { test, expect, describe, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.ts";
import {
  createAccount,
  createUser,
  truncateAll,
  updateToSystemUser,
} from "./helpers.ts";
import { randomUUID } from "node:crypto";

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

  test("transfering intial fund to a user", async () => {
    const systemUser = await createUser(SystemUser);
    await updateToSystemUser(systemUser.userId);

    const systemUserAccount = await createAccount(systemUser.tokenCookie);

    const userA = await createUser(UserA);
    const userAAccount = await createAccount(userA.tokenCookie);

    const res = await request(app)
      .post("/api/system/initial-funds")
      .set("Cookie", [systemUser.tokenCookie])
      .send({
        to: userAAccount,
        amount: 5000,
        idempotencyKey: randomUUID(),
      });

    expect(res.statusCode).toBe(201);
  });
});
