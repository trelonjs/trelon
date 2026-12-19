import type { ResolvedScaffold } from "../core/types.js";
import { drizzleAddon, kyselyAddon, prismaAddon } from "./databases.js";
import { LoggerAddon } from "./loggers.js";
import type { AddonDefinition, BootBinding } from "./types.js";
import { ValidatorAddon } from "./validators.js";

export const ADDONS: Record<string, AddonDefinition> = {
  drizzle: drizzleAddon,
  prisma: prismaAddon,
  kysely: kyselyAddon,
  pino: LoggerAddon("pino"),
  winston: LoggerAddon("winston"),
  zod: ValidatorAddon("zod"),
  arktype: ValidatorAddon("arktype"),
  valibot: ValidatorAddon("valibot"),
};

export function resolveAddons(ctx: ResolvedScaffold): AddonDefinition[] {
  return [ctx.db, ctx.logger, ctx.validator]
    .map((id) => (id ? ADDONS[id] : undefined))
    .filter((addon): addon is AddonDefinition => Boolean(addon));
}

export function collectBootBindings(
  ctx: ResolvedScaffold,
  addons: readonly AddonDefinition[] = resolveAddons(ctx),
): BootBinding[] {
  return addons
    .map((addon) => addon.bootBinding?.(ctx))
    .filter((binding): binding is BootBinding => Boolean(binding));
}
