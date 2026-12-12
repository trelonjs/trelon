import type { DbDriver } from "../../core/types.js";
import {
  DB_BOOT_BINDING,
  DRIVER_DEV_PACKAGES,
  DRIVER_ENV_EXAMPLE,
  DRIVER_PACKAGES,
} from "../shared.js";
import type { AddonDefinition } from "../types.js";

function schemaTypesSource(): string {
  return `export interface UserTable {
  id: number;
  email: string;
}

export interface DB {
  users: UserTable;
}
`;
}

function dbIndexSource(driver: DbDriver): string {
  switch (driver) {
    case "postgres":
      return `import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./schema.js";

export function createDb() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
  });
}
`;
    case "mysql":
      return `import { Kysely, MysqlDialect } from "kysely";
import { createPool } from "mysql2";
import type { DB } from "./schema.js";

export function createDb() {
  const pool = createPool(process.env.DATABASE_URL ?? "");
  return new Kysely<DB>({
    dialect: new MysqlDialect({ pool }),
  });
}
`;
    case "sqlite":
    default:
      return `import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import type { DB } from "./schema.js";

export function createDb() {
  const filePath = (process.env.DATABASE_URL ?? "file:./local.db").replace(/^file:/, "");
  const database = new Database(filePath);
  return new Kysely<DB>({
    dialect: new SqliteDialect({ database }),
  });
}
`;
  }
}

export const kyselyAddon: AddonDefinition = {
  id: "kysely",
  category: "database",
  dependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return ["kysely", ...DRIVER_PACKAGES[driver]];
  },
  devDependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return DRIVER_DEV_PACKAGES[driver];
  },
  bootBinding() {
    return DB_BOOT_BINDING;
  },
  async apply(ctx, write) {
    const driver = ctx.driver ?? "sqlite";
    await write(`${ctx.serverDir}/db/schema.ts`, schemaTypesSource());
    await write(`${ctx.serverDir}/db/index.ts`, dbIndexSource(driver));
    await write(".env.example", DRIVER_ENV_EXAMPLE[driver]);
  },
};
