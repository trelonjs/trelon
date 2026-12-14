import type { DbDriver } from "../core/types.js";
import type { BootBinding } from "./types.js";

/** Runtime driver packages every database addon installs for a driver. */
export const DRIVER_PACKAGES: Record<DbDriver, string[]> = {
  postgres: ["pg"],
  mysql: ["mysql2"],
  sqlite: ["better-sqlite3"],
};

/** Type packages for drivers that ship without their own types. */
export const DRIVER_DEV_PACKAGES: Record<DbDriver, string[]> = {
  postgres: ["@types/pg"],
  mysql: [],
  sqlite: ["@types/better-sqlite3"],
};

export const DRIVER_ENV_EXAMPLE: Record<DbDriver, string> = {
  postgres: "DATABASE_URL=postgresql://user:password@localhost:5432/mydb\n",
  mysql: "DATABASE_URL=mysql://user:password@localhost:3306/mydb\n",
  sqlite: "DATABASE_URL=file:./local.db\n",
};

export const DB_BOOT_BINDING: BootBinding = {
  key: "db",
  importPath: "./db/index.js",
  factoryName: "createDb",
};

export const LOGGER_BOOT_BINDING: BootBinding = {
  key: "logger",
  importPath: "./logger.js",
  factoryName: "createLogger",
};
