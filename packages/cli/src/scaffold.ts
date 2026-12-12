export function routeStub(method: string, canonicalPath: string): string {
  const verb = method.toLowerCase();
  const path = JSON.stringify(canonicalPath);
  const call = verb === "any" ? `t.any(${path}, ["GET", "POST"])` : `t.${verb}(${path})`;

  return `import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default ${call}.handler(async (cx) => {
  return json({ message: ${JSON.stringify(`Hello from ${canonicalPath}`)} });
});
`;
}

export function layoutStub(layoutId: string): string {
  return `import { t } from "@trelon/router";

export default t.layout(${JSON.stringify(layoutId)}).use(async (cx, next) => {
  return await next();
});
`;
}

export const APP_STUB = `import { defineTrelon } from "@trelon/router";

export default defineTrelon();
`;
