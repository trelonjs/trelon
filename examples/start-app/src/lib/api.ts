import { createClient } from "@trelon/client";

import type { RouteManifest } from "../server/.trelon/routes.gen";

export const api = createClient<RouteManifest>({
  baseUrl: "/api",
});
