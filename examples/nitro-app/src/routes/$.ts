import { t } from "@trelon/router";

export default t.layout("/*").use(async (_ctx, next) => next({ appName: "nitro-app" }));
