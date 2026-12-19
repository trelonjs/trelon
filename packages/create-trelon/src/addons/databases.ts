import type { DbDriver, ResolvedScaffold } from "../core/types.js";
import {
  DB_BOOT_BINDING,
  DRIVER_DEV_PACKAGES,
  DRIVER_ENV_EXAMPLE,
  DRIVER_PACKAGES,
} from "./shared.js";
import type { AddonDefinition } from "./types.js";

const SQL_DIALECT: Record<DbDriver, string> = {
  postgres: "postgresql",
  mysql: "mysql",
  sqlite: "sqlite",
};

const PRISMA_VERSION = "^7.10.0";
const prismaPkg = (name: string) => `${name}@${PRISMA_VERSION}`;

const PRISMA_DRIVER_PACKAGES: Record<DbDriver, string[]> = {
  postgres: [prismaPkg("@prisma/adapter-pg"), "pg"],
  mysql: [prismaPkg("@prisma/adapter-mariadb"), "mariadb"],
  sqlite: [prismaPkg("@prisma/adapter-better-sqlite3"), "better-sqlite3"],
};

const PG_POOL = `const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
  });`;

const SQLITE_PATH = `const filePath = (process.env.DATABASE_URL ?? "file:./local.db").replace(/^file:/, "");`;

function defineDatabaseAddon(spec: {
  dependencies: (driver: DbDriver) => string[];
  devDependencies: (driver: DbDriver) => string[];
  scripts?: Record<string, string>;
  files: (driver: DbDriver, serverDir: string) => Record<string, string>;
}): AddonDefinition {
  const driverOf = (ctx: ResolvedScaffold): DbDriver => ctx.driver ?? "sqlite";
  return {
    dependencies: (ctx) => spec.dependencies(driverOf(ctx)),
    devDependencies: (ctx) => spec.devDependencies(driverOf(ctx)),
    ...(spec.scripts ? { scripts: () => spec.scripts! } : {}),
    bootBinding: () => DB_BOOT_BINDING,
    async apply(ctx, write) {
      const driver = driverOf(ctx);
      await Promise.all([
        ...Object.entries(spec.files(driver, ctx.serverDir)).map(([file, content]) =>
          write(file, content),
        ),
        write(".env.example", DRIVER_ENV_EXAMPLE[driver]),
      ]);
    },
  };
}

const DRIZZLE_SCHEMA: Record<DbDriver, string> = {
  postgres: `import { pgTable, serial, text } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
});
`,
  mysql: `import { mysqlTable, serial, varchar } from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 255 }).notNull(),
});
`,
  sqlite: `import { sqliteTable, integer, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  email: text("email").notNull(),
});
`,
};

const DRIZZLE_INDEX: Record<DbDriver, string> = {
  postgres: `import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export function createDb() {
  ${PG_POOL}
  return drizzle(pool, { schema });
}
`,
  mysql: `import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import * as schema from "./schema.js";

export function createDb() {
  const pool = mysql.createPool(process.env.DATABASE_URL ?? "");
  return drizzle(pool, { schema, mode: "default" });
}
`,
  sqlite: `import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema.js";

export function createDb() {
  ${SQLITE_PATH}
  const client = new Database(filePath);
  return drizzle(client, { schema });
}
`,
};

const KYSELY_SCHEMA = `export interface UserTable {
  id: number;
  email: string;
}

export interface DB {
  users: UserTable;
}
`;

const KYSELY_INDEX: Record<DbDriver, string> = {
  postgres: `import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { DB } from "./schema.js";

export function createDb() {
  ${PG_POOL}
  return new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
  });
}
`,
  mysql: `import { Kysely, MysqlDialect } from "kysely";
import { createPool } from "mysql2";
import type { DB } from "./schema.js";

export function createDb() {
  const pool = createPool(process.env.DATABASE_URL ?? "");
  return new Kysely<DB>({
    dialect: new MysqlDialect({ pool }),
  });
}
`,
  sqlite: `import Database from "better-sqlite3";
import { Kysely, SqliteDialect } from "kysely";
import type { DB } from "./schema.js";

export function createDb() {
  ${SQLITE_PATH}
  const database = new Database(filePath);
  return new Kysely<DB>({
    dialect: new SqliteDialect({ database }),
  });
}
`,
};

const PRISMA_INDEX: Record<DbDriver, string> = {
  postgres: `import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  });
  return new PrismaClient({ adapter });
}
`,
  mysql: `import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaMariaDb(process.env.DATABASE_URL ?? "mariadb://root:@localhost:3306/mydb");
  return new PrismaClient({ adapter });
}
`,
  sqlite: `import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL ?? "file:./local.db",
  });
  return new PrismaClient({ adapter });
}
`,
};

const PRISMA_CONFIG = `import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
`;

export const drizzleAddon = defineDatabaseAddon({
  dependencies: (d) => ["drizzle-orm", ...DRIVER_PACKAGES[d]],
  devDependencies: (d) => ["drizzle-kit", ...DRIVER_DEV_PACKAGES[d]],
  scripts: { "db:generate": "drizzle-kit generate", "db:push": "drizzle-kit push" },
  files: (d, serverDir) => ({
    [`${serverDir}/db/schema.ts`]: DRIZZLE_SCHEMA[d],
    [`${serverDir}/db/index.ts`]: DRIZZLE_INDEX[d],
    "drizzle.config.ts": `import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./${serverDir}/db/schema.ts",
  out: "./drizzle",
  dialect: "${SQL_DIALECT[d]}",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "",
  },
});
`,
  }),
});

export const kyselyAddon = defineDatabaseAddon({
  dependencies: (d) => ["kysely", ...DRIVER_PACKAGES[d]],
  devDependencies: (d) => DRIVER_DEV_PACKAGES[d],
  files: (d, serverDir) => ({
    [`${serverDir}/db/schema.ts`]: KYSELY_SCHEMA,
    [`${serverDir}/db/index.ts`]: KYSELY_INDEX[d],
  }),
});

export const prismaAddon = defineDatabaseAddon({
  dependencies: (d) => [prismaPkg("@prisma/client"), ...PRISMA_DRIVER_PACKAGES[d]],
  devDependencies: (d) => [prismaPkg("prisma"), ...DRIVER_DEV_PACKAGES[d]],
  scripts: { "db:generate": "prisma generate", "db:push": "prisma db push" },
  files: (d, serverDir) => ({
    "prisma.config.ts": PRISMA_CONFIG,
    "prisma/schema.prisma": `generator client {
  provider = "prisma-client"
  output   = "../${serverDir}/db/prisma"
}

datasource db {
  provider = "${SQL_DIALECT[d]}"
}

model User {
  id    Int    @id @default(autoincrement())
  email String
}
`,
    [`${serverDir}/db/index.ts`]: PRISMA_INDEX[d],
  }),
});
