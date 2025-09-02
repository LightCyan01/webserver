import { describe, it, expect, beforeAll } from "vitest";
import {
  hashPassword,
  checkPasswordHash,
  makeJWT,
  validateJWT,
} from "./auth.js";

// Password Hashing Tests
describe("Password Hashing", () => {
  const password1 = "correctPassword123!";
  const password2 = "anotherPassword456!";
  let hash1: string;
  let hash2: string;

  beforeAll(async () => {
    hash1 = await hashPassword(password1);
    hash2 = await hashPassword(password2);
  });

  it("should return true for the correct password", async () => {
    const result = await checkPasswordHash(password1, hash1);
    expect(result).toBe(true);
  });

  it("should return false for the wrong password", async () => {
    const result = await checkPasswordHash(password2, hash1);
    expect(result).toBe(false);
  });
});

// JWT Tests
const secret = "supersecret";
describe("JWT", () => {
  const userID = "user-123";
  let token: string;
  let expiredToken: string;

  it("should create and validate a JWT", () => {
    token = makeJWT(userID, 60, secret); // expires in 60 seconds
    const sub = validateJWT(token, secret);
    expect(sub).toBe(userID);
  });

  it("should reject expired JWTs", () => {
    // Create a token that expires immediately
    expiredToken = makeJWT(userID, 0, secret);
    expect(() => validateJWT(expiredToken, secret)).toThrow();
  });

  it("should reject JWTs signed with the wrong secret", () => {
    token = makeJWT(userID, 60, secret);
    expect(() => validateJWT(token, "wrongsecret")).toThrow();
  });
});
