import type { DbDriver } from "../../core/types.js";
import { DB_BOOT_BINDING, DRIVER_DEV_PACKAGES, DRIVER_ENV_EXAMPLE } from "../shared.js";
import type { AddonDefinition } from "../types.js";

const PRISMA_VERSION = "^7.10.0";

function prismaPackage(name: string): string {
  return `${name}@${PRISMA_VERSION}`;
}

function prismaProvider(driver: DbDriver): string {
  switch (driver) {
    case "postgres":
      return "postgresql";
    case "mysql":
      return "mysql";
    case "sqlite":
    default:
      return "sqlite";
  }
}

function driverPackages(driver: DbDriver): string[] {
  switch (driver) {
    case "postgres":
      return [prismaPackage("@prisma/adapter-pg"), "pg"];
    case "mysql":
      return [prismaPackage("@prisma/adapter-mariadb"), "mariadb"];
    case "sqlite":
    default:
      return [prismaPackage("@prisma/adapter-better-sqlite3"), "better-sqlite3"];
  }
}

function dbIndexSource(driver: DbDriver): string {
  switch (driver) {
    case "postgres":
      return `import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  });
  return new PrismaClient({ adapter });
}
`;
    case "mysql":
      return `import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaMariaDb(process.env.DATABASE_URL ?? "mariadb://root:@localhost:3306/mydb");
  return new PrismaClient({ adapter });
}
`;
    case "sqlite":
    default:
      return `import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "./prisma/client.js";

export function createDb() {
  const adapter = new PrismaBetterSqlite3({
    url: process.env.DATABASE_URL ?? "file:./local.db",
  });
  return new PrismaClient({ adapter });
}
`;
  }
}

function prismaConfigSource(): string {
  return `import "dotenv/config";
import { defineConfig, env } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  datasource: {
    url: env("DATABASE_URL"),
  },
});
`;
}

function schemaSource(driver: DbDriver, serverDir: string): string {
  const provider = prismaProvider(driver);
  return `generator client {
  provider = "prisma-client"
  output   = "../${serverDir}/db/prisma"
}

datasource db {
  provider = "${provider}"
}

model User {
  id    Int    @id @default(autoincrement())
  email String
}
`;
}

export const prismaAddon: AddonDefinition = {
  id: "prisma",
  category: "database",
  dependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return [prismaPackage("@prisma/client"), ...driverPackages(driver)];
  },
  devDependencies(ctx) {
    const driver = ctx.driver ?? "sqlite";
    return [prismaPackage("prisma"), ...DRIVER_DEV_PACKAGES[driver]];
  },
  scripts() {
    return {
      "db:generate": "prisma generate",
      "db:push": "prisma db push",
    };
  },
  bootBinding() {
    return DB_BOOT_BINDING;
  },
  async apply(ctx, write) {
    const driver = ctx.driver ?? "sqlite";
    await write("prisma.config.ts", prismaConfigSource());
    await write("prisma/schema.prisma", schemaSource(driver, ctx.serverDir));
    await write(`${ctx.serverDir}/db/index.ts`, dbIndexSource(driver));
    await write(".env.example", DRIVER_ENV_EXAMPLE[driver]);
  },
};
