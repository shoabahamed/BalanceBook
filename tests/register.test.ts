import { test, expect, describe, beforeEach } from "vitest";
import request from "supertest";
import app from "../src/app.ts";
import { truncateAll } from "./helpers.ts";

const email = "test1@gmail.com";
const name = "test1";
const password = "123456";

describe("POST api/auth/register", () => {
  beforeEach(async () => {
    await truncateAll();
  });

  test("register with email, password and named", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: email,
      name: name,
      password: password,
    });

    expect(res.statusCode).toBe(201);

    const cookies = res.headers["set-cookie"];

    expect(cookies[0]).toContain("token");
  });

  test("trying to register with same email again", async () => {
    await request(app).post("/api/auth/register").send({
      email: email,
      name: name,
      password: password,
    });

    const res = await request(app).post("/api/auth/register").send({
      email: email,
      name: name,
      password: password,
    });

    expect(res.statusCode).toBe(409);
  });
});
