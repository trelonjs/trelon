import { t } from "@trelon/router";

export default t.layout("/*").use(async (_args, next) => {
  return await next();
});
