import { t } from "@trelon/router";

export default t.layout("/*").use(async (_cx, next) => {
  return await next();
});
