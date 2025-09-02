import { db } from "../../index.js";
import { users } from "../schema.js";
import { eq } from "drizzle-orm";

export async function upgradeChirpyRed(userId: string) {
  const now = new Date();
  const [updated] = await db
    .update(users)
    .set({ is_chirpy_red: true, updatedAt: now })
    .where(eq(users.id, userId))
    .returning();
  return updated;
}
