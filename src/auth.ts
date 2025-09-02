import crypto from "crypto";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import type { Request } from "express";

export function makeRefreshToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export async function hashPassword(password: string): Promise<string> {
  const saltRounds = 10;
  return await bcrypt.hash(password, saltRounds);
}

export async function checkPasswordHash(
  password: string,
  hash: string
): Promise<boolean> {
  return await bcrypt.compare(password, hash);
}

export function makeJWT(
  userID: string,
  expiresIn: number,
  secret: string
): string {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + expiresIn;
  const payload: Pick<jwt.JwtPayload, "iss" | "sub" | "iat" | "exp"> = {
    iss: "chirpy",
    sub: userID,
    iat,
    exp,
  };
  return jwt.sign(payload, secret);
}

export function validateJWT(tokenString: string, secret: string): string {
  try {
    const decoded = jwt.verify(tokenString, secret) as jwt.JwtPayload;
    if (!decoded.sub) throw new Error("JWT missing sub field");
    return decoded.sub;
  } catch (err) {
    throw new Error("Invalid or expired JWT");
  }
}

export function getBearerToken(req: Request): string {
  const authHeader = req.get("Authorization");
  if (!authHeader) throw new Error("Missing Authorization header");
  const match = authHeader.match(/^Bearer\s+(.+)$/);
  if (!match) throw new Error("Invalid Authorization header format");
  return match[1];
}

export function getAPIKey(req: Request): string {
  const authHeader = req.get("Authorization");
  if (!authHeader) throw new Error("Missing Authorization header");
  const match = authHeader.match(/^ApiKey\s+(.+)$/);
  if (!match) throw new Error("Invalid Authorization header format");
  return match[1];
}
