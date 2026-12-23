import { createClient } from "@trelon/client";

import type { AppManifest } from "./server/.trelon/routes.gen";

export const api = createClient<AppManifest>({
  baseUrl: "/api",
});

// Call routes with the same shape as the files under src/server/routes:
//
//   const response = await api.get("/"); // GET /api
//   if (response.ok) console.log(await response.json());
