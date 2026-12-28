import { createClient } from "@trelon/client";

import type { AppManifest } from "./server/.trelon/routes.gen";

export const api = createClient<AppManifest>({
  baseUrl: "/api",
});
