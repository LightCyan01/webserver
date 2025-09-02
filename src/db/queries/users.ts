import { db } from "../index.js";
import { NewUser, users, chirps } from "../schema.js";
import { eq } from "drizzle-orm";

export async function createUser(user: NewUser) {
  const [result] = await db
    .insert(users)
    .values(user)
    .onConflictDoNothing()
    .returning();
  return result;
}

export async function getAllChirps() {
  const results = await db.select().from(chirps).orderBy(chirps.createdAt);
  return results;
}

export async function getChirpById(chirpID: string) {
  const [result] = await db.select().from(chirps).where(eq(chirps.id, chirpID));
  return result;
}

export async function getUserByEmail(email: string) {
  const [result] = await db.select().from(users).where(eq(users.email, email));
  return result;
}
