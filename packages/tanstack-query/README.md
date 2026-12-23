# @trelon/tanstack-query

TanStack Query adapter for Trelon: infer query keys, `queryOptions` and `mutationOptions` from your `AppManifest`.

## Installation

```bash
npm install @trelon/tanstack-query
# or
pnpm add @trelon/tanstack-query
```

## Usage

```ts
import { createQueryUtils } from "@trelon/tanstack-query";

import type { AppManifest } from "../.trelon/routes.gen.js";

export const api = createQueryUtils<AppManifest>({ baseUrl: "/api" });
```

Pass the HTTP verb and exact route pattern from your manifest:

```ts
useQuery(api.get("/users/:id").queryOptions({ param: { id } }));
useMutation(api.post("/admin/reports").mutationOptions());
queryClient.invalidateQueries({ queryKey: api.key("/admin") });
```

To reuse a client you already created, pass it as `client` instead of the client options.

## Documentation

Guides and API reference: [trelon.dev](https://trelon.dev/docs/guides/client/tanstack-query)

## License

[ISC](https://github.com/trelonjs/trelon/blob/main/LICENSE)
