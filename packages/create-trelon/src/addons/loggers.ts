import type { LoggerId } from "../core/types.js";
import { LOGGER_BOOT_BINDING } from "./shared.js";
import type { AddonDefinition } from "./types.js";

const LOGGER_SOURCES: Record<LoggerId, string> = {
  pino: `import pino from "pino";

export function createLogger() {
  return pino({ level: process.env.LOG_LEVEL ?? "info" });
}
`,
  winston: `import winston from "winston";

export function createLogger() {
  return winston.createLogger({
    level: process.env.LOG_LEVEL ?? "info",
    format: winston.format.json(),
    transports: [new winston.transports.Console()],
  });
}
`,
};

export const LoggerAddon = (logger: LoggerId): AddonDefinition => ({
  dependencies: () => [logger],
  devDependencies: () => [],
  bootBinding: () => LOGGER_BOOT_BINDING,
  async apply(ctx, write) {
    await write(`${ctx.serverDir}/logger.ts`, LOGGER_SOURCES[logger]);
  },
});
