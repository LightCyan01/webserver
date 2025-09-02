import "dotenv/config";
import type { MigrationConfig } from "drizzle-orm/migrator";

export type DBConfig = {
  url: string;
  migrationConfig: MigrationConfig;
};

export type APIConfig = {
  fileserverHits: number;
  db: DBConfig;
  platform: string;
  jwtSecret: string;
  polkaKey: string;
};

export const config: APIConfig = {
  fileserverHits: 0,
  db: {
    url: process.env.DB_URL || "",
    migrationConfig: {
      migrationsFolder: "./src/generated",
    },
  },
  platform: process.env.PLATFORM || "",
  jwtSecret: process.env.JWT_SECRET || "",
  polkaKey: process.env.POLKA_KEY || "",
};
