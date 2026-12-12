import type { DbDriver } from "../../core/types.js";
import {
  DB_BOOT_BINDING,
  DRIVER_DEV_PACKAGES,
  DRIVER_ENV_EXAMPLE,
  DRIVER_PACKAGES,
} from "../shared.js";
import type { AddonDefinition } from "../types.js";

function schemaSource(driver: DbDriver): string {
  switch (driver) {
    case "postgres":
      return `import { pgTable, serial, text } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
});
`;
    case "mysql":
      return `import { mysqlTable, serial, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 255 }).notNull(),
});
`;
    case "sqlite":
    default:
      return `import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
});
`;
  }
}

function dbIndexSource(driver: DbDriver): string {
  switch (driver) {
    case "postgres":
      return `import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export function createDb() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });
  return drizzle(pool, { schema });
}
`;
    case "mysql":
      return `import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema.js";

export function createDb() {
  const pool = mysql.createPool(process.env.DATABASE_URL ?? "");
  return drizzle(pool, { schema, mode: "default" });
}
`;
    case "sqlite":
    default:
      return `import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

export function createDb() {
  const filePath = (process.env.DATABASE_URL ?? "file:./local.db").replace(/^file:/, "");
  const client = new Database(filePath);
  return drizzle(client, { schema });
}
`;
  }
}

function drizzleConfigSource(driver: DbDriver, serverDir: string): string {
  const dialect = driver === "postgres" ? "postgresql" : driver === "mysql" ? "mysql" : "sqlite";
  return `import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./${serverDir}/db/schema.ts",
  out: "./drizzle",
  dialect: "${dialect}",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
`;
}

export const drizzleAddon: AddonDefinition = {
  id: "drizzle",
  category: "database",
  dependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return ["drizzle-orm", ...DRIVER_PACKAGES[driver]];
  },
  devDependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return ["drizzle-kit", ...DRIVER_DEV_PACKAGES[driver]];
  },
  scripts() {
    return {
      "db:generate": "drizzle-kit generate",
      "db:push": "drizzle-kit push",
    };
  },
  bootBinding() {
    return DB_BOOT_BINDING;
  },
  async apply(ctx, write) {
    const driver = ctx.driver ?? "sqlite";
    await write(`${ctx.serverDir}/db/schema.ts`, schemaSource(driver));
    await write(`${ctx.serverDir}/db/index.ts`, dbIndexSource(driver));
    await write("drizzle.config.ts", drizzleConfigSource(driver, ctx.serverDir));
    await write(".env.example", DRIVER_ENV_EXAMPLE[driver]);
  },
};
