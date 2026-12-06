import jwt, { type JwtPayload } from "jsonwebtoken";

import type { Request, Response, NextFunction } from "express";
import { db } from "../db/index.ts";
import { createHash } from "node:crypto";
import { revokedTokens } from "../db/schema/revoke-token.schema.ts";
import { eq } from "drizzle-orm";
import { users } from "../db/schema/user.schema.ts";
import { env } from "../config/env.ts";
import { AppError } from "../utils/AppError.ts";

export interface TokenPayload extends JwtPayload {
  userId: string;
}

function extractToken(req: Request): string | undefined {
  if (typeof req.cookies?.token === "string" && req.cookies.token) {
    return req.cookies.token;
  }

  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7).trim() || undefined;
  }

  return undefined;
}

async function authenticateRequest(req: Request) {
  const token = extractToken(req);

  if (!token) {
    throw new AppError("Unauthorized access, token is missing", 401);
  }

  // ONLY wrap jwt.verify in try/catch — NOT the database queries below!
  let decoded: TokenPayload;
  try {
    const verified = jwt.verify(token, env.JWT_SECRET);
    if (typeof verified === "string" || typeof verified.userId !== "string") {
      throw new AppError("Unauthorized access, token is invalid", 401);
    }
    decoded = verified as TokenPayload;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError("Unauthorized access, token is invalid", 401);
  }

  // DB queries run OUTSIDE try/catch so real DB outages become 500s, not fake 401s
  const tokenHash = createHash("sha256").update(token).digest("hex");

  const [revoked] = await db
    .select({ id: revokedTokens.id })
    .from(revokedTokens)
    .where(eq(revokedTokens.tokenHash, tokenHash))
    .limit(1);

  if (revoked) {
    throw new AppError("Unauthorized access, token is invalid", 401);
  }

  const [user] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      systemUser: users.systemUser,
    })
    .from(users)
    .where(eq(users.id, decoded.userId))
    .limit(1);

  if (!user) {
    throw new AppError("Unauthorized access, token is invalid", 401);
  }

  return user;
}

export async function authMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  req.user = await authenticateRequest(req);
  next();
}

export async function systemUserMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const user = await authenticateRequest(req);

  if (!user.systemUser) {
    throw new AppError("Forbidden access, not a system user", 403);
  }

  req.user = user;
  next();
}
