import { createClient } from "@trelon/client";

import type { RouteManifest } from "./.trelon/routes.gen.js";

export const client = createClient<RouteManifest>({
  baseUrl: "http://localhost:5173",
});
