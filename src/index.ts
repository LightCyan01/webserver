import express from "express";
import { config } from "./config.js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createUser } from "./db/queries/users.js";
import { getAllChirps, getChirpById } from "./db/queries/users.js";
import { users, chirps } from "./db/schema.js";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { v4 as uuidv4 } from "uuid";
import { hashPassword, checkPasswordHash } from "./auth.js";
import { getUserByEmail } from "./db/queries/users.js";
import {
  makeJWT,
  getBearerToken,
  validateJWT,
  makeRefreshToken,
} from "./auth.js";
import { eq } from "drizzle-orm";
import { upgradeChirpyRed } from "./db/queries/upgradeChirpyRed.js";
import { getAPIKey } from "./auth.js";

const dbClient = postgres(config.db.url);
export const db = drizzle(dbClient);

// Custom error classes
class BadRequestError extends Error {
  status = 400;
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}
class UnauthorizedError extends Error {
  status = 401;
  constructor(message: string) {
    super(message);
    this.name = "UnauthorizedError";
  }
}
class ForbiddenError extends Error {
  status = 403;
  constructor(message: string) {
    super(message);
    this.name = "ForbiddenError";
  }
}
class NotFoundError extends Error {
  status = 404;
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

// Utility type to exclude hashed_password from user response
export type UserResponse = {
  id: string;
  email: string;
  createdAt: string;
  updatedAt: string;
  isChirpyRed: boolean;
};

const app = express();
app.use(express.json());
app.use(middlewareLogResponses);
app.use(middlewareMetricsInc);

app.use("/app", express.static("./src/app"));
app.get("/api/healthz", handlerReadiness);
app.get("/admin/metrics", handlerAdminMetrics);
app.post("/admin/reset", handlerAdminReset);
app.post("/api/users", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== "string" || !email.includes("@")) {
      throw new BadRequestError("Invalid email");
    }
    if (typeof password !== "string" || password.length < 1) {
      throw new BadRequestError("Password required");
    }
    const hashed_password = await hashPassword(password);
    const now = new Date();
    const user = await createUser({
      email,
      hashed_password,
      createdAt: now,
      updatedAt: now,
    });
    if (!user) {
      throw new BadRequestError("User could not be created");
    }
    const response: UserResponse = {
      id: user.id,
      email: user.email,
      createdAt:
        user.createdAt instanceof Date
          ? user.createdAt.toISOString()
          : user.createdAt,
      updatedAt:
        user.updatedAt instanceof Date
          ? user.updatedAt.toISOString()
          : user.updatedAt,
      isChirpyRed: user.is_chirpy_red,
    };
    res.status(201).json(response);
  } catch (err) {
    next(err);
  }
});
app.post("/api/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    if (typeof email !== "string" || typeof password !== "string") {
      throw new UnauthorizedError("Incorrect email or password");
    }
    const user = await getUserByEmail(email);
    if (!user) {
      throw new UnauthorizedError("Incorrect email or password");
    }
    const valid = await checkPasswordHash(password, user.hashed_password);
    if (!valid) {
      throw new UnauthorizedError("Incorrect email or password");
    }
    const response: UserResponse = {
      id: user.id,
      email: user.email,
      createdAt:
        user.createdAt instanceof Date
          ? user.createdAt.toISOString()
          : user.createdAt,
      updatedAt:
        user.updatedAt instanceof Date
          ? user.updatedAt.toISOString()
          : user.updatedAt,
      isChirpyRed: user.is_chirpy_red,
    };
    // Generate JWT access token (expires in 1 hour)
    const token = makeJWT(user.id, 60 * 60, config.jwtSecret);
    // Generate refresh token (expires in 60 days)
    const refreshToken = makeRefreshToken();
    const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000); // 60 days
    await (
      await import("./db/queries/refreshTokens.js")
    ).createRefreshToken(refreshToken, user.id, expiresAt);
    res.status(200).json({
      ...response,
      token,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/refresh - issue new access token if refresh token is valid
app.post("/api/refresh", async (req, res, next) => {
  try {
    const refreshToken = getBearerToken(req);
    const tokenRecord = await (
      await import("./db/queries/refreshTokens.js")
    ).getRefreshToken(refreshToken);
    if (
      !tokenRecord ||
      tokenRecord.revokedAt ||
      new Date(tokenRecord.expiresAt) < new Date()
    ) {
      throw new UnauthorizedError("Invalid or expired refresh token");
    }
    const token = makeJWT(tokenRecord.userId, 60 * 60, config.jwtSecret);
    res.status(200).json({ token });
  } catch (err) {
    next(err);
  }
});

// POST /api/revoke - revoke refresh token
app.post("/api/revoke", async (req, res, next) => {
  try {
    const refreshToken = getBearerToken(req);
    const tokenRecord = await (
      await import("./db/queries/refreshTokens.js")
    ).getRefreshToken(refreshToken);
    if (!tokenRecord || tokenRecord.revokedAt) {
      throw new UnauthorizedError("Invalid or already revoked refresh token");
    }
    await (
      await import("./db/queries/refreshTokens.js")
    ).revokeRefreshToken(refreshToken);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

app.post("/api/chirps", async (req, res, next) => {
  try {
    const { body } = req.body;
    if (typeof body !== "string") {
      throw new BadRequestError("Invalid chirp format");
    }
    if (body.length > 140) {
      throw new BadRequestError("Chirp is too long. Max length is 140");
    }
    // JWT authentication: extract and validate token
    let userId: string;
    try {
      const token = getBearerToken(req);
      userId = validateJWT(token, config.jwtSecret);
    } catch (err) {
      throw new UnauthorizedError("Invalid or missing JWT");
    }
    // Profanity filter
    const profaneWords = ["kerfuffle", "sharbert", "fornax"];
    const cleanedBody = body
      .split(" ")
      .map((word) =>
        profaneWords.includes(word.toLowerCase()) ? "****" : word
      )
      .join(" ");
    const now = new Date();
    const id = uuidv4();
    const [chirp] = await db
      .insert(chirps)
      .values({
        id,
        body: cleanedBody,
        userId,
        createdAt: now,
        updatedAt: now,
      })
      .returning();
    if (!chirp) {
      throw new BadRequestError("Chirp could not be created");
    }
    res.status(201).json({
      id: chirp.id,
      createdAt:
        chirp.createdAt instanceof Date
          ? chirp.createdAt.toISOString()
          : chirp.createdAt,
      updatedAt:
        chirp.updatedAt instanceof Date
          ? chirp.updatedAt.toISOString()
          : chirp.updatedAt,
      body: chirp.body,
      userId: chirp.userId,
    });
  } catch (err) {
    next(err);
  }
});
app.get("/api/chirps", async (req, res, next) => {
  try {
    let authorId = "";
    let authorIdQuery = req.query.authorId;
    if (typeof authorIdQuery === "string") {
      authorId = authorIdQuery;
    }
    let chirps = await getAllChirps();
    if (authorId) {
      chirps = chirps.filter((chirp) => chirp.userId === authorId);
    }
    // Sort chirps by createdAt
    let sort = "asc";
    let sortQuery = req.query.sort;
    if (sortQuery === "desc") {
      sort = "desc";
    }
    chirps.sort((a, b) => {
      const aTime = new Date(a.createdAt).getTime();
      const bTime = new Date(b.createdAt).getTime();
      return sort === "asc" ? aTime - bTime : bTime - aTime;
    });
    const formatted = chirps.map((chirp) => ({
      id: chirp.id,
      createdAt:
        chirp.createdAt instanceof Date
          ? chirp.createdAt.toISOString()
          : chirp.createdAt,
      updatedAt:
        chirp.updatedAt instanceof Date
          ? chirp.updatedAt.toISOString()
          : chirp.updatedAt,
      body: chirp.body,
      userId: chirp.userId,
    }));
    res.status(200).json(formatted);
  } catch (err) {
    next(err);
  }
});
app.get("/api/chirps/:chirpID", async (req, res, next) => {
  try {
    const chirpID = req.params.chirpID;
    const chirp = await getChirpById(chirpID);
    if (!chirp) {
      throw new NotFoundError("Chirp not found");
    }
    res.status(200).json({
      id: chirp.id,
      createdAt:
        chirp.createdAt instanceof Date
          ? chirp.createdAt.toISOString()
          : chirp.createdAt,
      updatedAt:
        chirp.updatedAt instanceof Date
          ? chirp.updatedAt.toISOString()
          : chirp.updatedAt,
      body: chirp.body,
      userId: chirp.userId,
    });
  } catch (err) {
    next(err);
  }
});
app.put("/api/users", async (req, res, next) => {
  try {
    // Require access token
    let userId: string;
    try {
      const token = getBearerToken(req);
      userId = validateJWT(token, config.jwtSecret);
    } catch (err) {
      throw new UnauthorizedError("Invalid or missing JWT");
    }
    const { email, password } = req.body;
    if (typeof email !== "string" || !email.includes("@")) {
      throw new BadRequestError("Invalid email");
    }
    if (typeof password !== "string" || password.length < 1) {
      throw new BadRequestError("Password required");
    }
    // Hash new password
    const hashed_password = await hashPassword(password);
    const now = new Date();
    // Update user in DB
    const [updated] = await db
      .update(users)
      .set({
        email,
        hashed_password,
        updatedAt: now,
      })
      .where(eq(users.id, userId))
      .returning();
    if (!updated) {
      throw new NotFoundError("User not found");
    }
    // Respond with updated user info (no password)
    res.status(200).json({
      id: updated.id,
      email: updated.email,
      createdAt:
        updated.createdAt instanceof Date
          ? updated.createdAt.toISOString()
          : updated.createdAt,
      updatedAt:
        updated.updatedAt instanceof Date
          ? updated.updatedAt.toISOString()
          : updated.updatedAt,
      isChirpyRed: updated.is_chirpy_red,
    });
  } catch (err) {
    next(err);
  }
});
app.delete("/api/chirps/:chirpID", async (req, res, next) => {
  try {
    // Authenticate user
    let userId: string;
    try {
      const token = getBearerToken(req);
      userId = validateJWT(token, config.jwtSecret);
    } catch (err) {
      throw new UnauthorizedError("Invalid or missing JWT");
    }
    const chirpID = req.params.chirpID;
    // Find chirp
    const chirp = await getChirpById(chirpID);
    if (!chirp) {
      throw new NotFoundError("Chirp not found");
    }
    // Only author can delete
    if (chirp.userId !== userId) {
      throw new ForbiddenError("You are not the author of this chirp");
    }
    // Delete chirp
    await db.delete(chirps).where(eq(chirps.id, chirpID));
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});
app.post("/api/polka/webhooks", async (req, res, next) => {
  try {
    // Check Polka API key
    let apiKey: string;
    try {
      apiKey = getAPIKey(req);
    } catch (err) {
      return res.status(401).json({ error: "Missing or invalid API key" });
    }
    if (apiKey !== config.polkaKey) {
      return res.status(401).json({ error: "Invalid API key" });
    }
    const { event, data } = req.body;
    if (event !== "user.upgraded") {
      return res.status(204).send();
    }
    const userId = data?.userId;
    if (!userId) {
      return res.status(400).json({ error: "Missing userId in webhook data" });
    }
    const updated = await upgradeChirpyRed(userId);
    if (!updated) {
      return res.status(404).json({ error: "User not found" });
    }
    return res.status(204).send();
  } catch (err) {
    next(err);
  }
});

function handlerReadiness(req: express.Request, res: express.Response) {
  res.set("Content-Type", "text/plain; charset=utf-8");
  res.status(200).send("OK");
}

function handlerAdminMetrics(req: express.Request, res: express.Response) {
  res.set("Content-Type", "text/html; charset=utf-8");
  res.send(`
    <html>
      <body>
        <h1>Welcome, Chirpy Admin</h1>
        <p>Chirpy has been visited ${config.fileserverHits} times!</p>
      </body>
    </html>
  `);
}

function handlerAdminReset(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  (async () => {
    try {
      if (config.platform !== "dev") {
        throw new ForbiddenError("Forbidden: Not in dev environment");
      }
      await db.delete(users);
      config.fileserverHits = 0;
      res.set("Content-Type", "text/plain; charset=utf-8");
      res.send("Hits: 0");
    } catch (err) {
      next(err);
    }
  })();
}

// Middleware
function middlewareLogResponses(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 400) {
      console.log(
        `[NON-OK] ${req.method} ${req.url} - Status: ${res.statusCode}`
      );
    }
  });
  next();
}

function middlewareMetricsInc(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  if (req.path.startsWith("/app")) {
    config.fileserverHits++;
  }
  next();
}

// Error-handling middleware
app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (
      err &&
      err.status &&
      err.message &&
      (err instanceof BadRequestError ||
        err instanceof UnauthorizedError ||
        err instanceof ForbiddenError ||
        err instanceof NotFoundError)
    ) {
      res.status(err.status).json({ error: err.message });
    } else {
      console.log(err);
      res.status(500).json({ error: "Something went wrong on our end" });
    }
  }
);

// Run migrations at startup
(async () => {
  const migrationClient = postgres(config.db.url, { max: 1 });
  await migrate(drizzle(migrationClient), config.db.migrationConfig);
  await migrationClient.end();
})();

app.listen(8080, () => {
  console.log("Server is running on port 8080");
});
