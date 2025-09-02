import { db } from "../../index.js";
import { refreshTokens } from "../schema.js";
import { eq } from "drizzle-orm";

export async function createRefreshToken(
  token: string,
  userId: string,
  expiresAt: Date
) {
  const now = new Date();
  await db.insert(refreshTokens).values({
    token,
    userId,
    createdAt: now,
    updatedAt: now,
    expiresAt,
    revokedAt: null,
  });
}

export async function getRefreshToken(token: string) {
  const result = await db
    .select()
    .from(refreshTokens)
    .where(eq(refreshTokens.token, token));
  return result[0];
}

export async function revokeRefreshToken(token: string) {
  const now = new Date();
  await db
    .update(refreshTokens)
    .set({ revokedAt: now, updatedAt: now })
    .where(eq(refreshTokens.token, token));
}
