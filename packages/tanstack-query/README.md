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

Every `$verb` stays callable and gains helpers inferred from the manifest:

```ts
useQuery(api.users._id.$get.queryOptions({ param: { id } }));
useMutation(api.admin.reports.$post.mutationOptions());
queryClient.invalidateQueries({ queryKey: api.admin.key() });
```

To decorate a client you already created, pass it as `client` instead of the client options.

## Documentation

Guides and API reference: [trelon.dev](https://trelon.dev/docs/guides/client/tanstack-query)

## License

[ISC](https://github.com/trelonjs/trelon/blob/main/LICENSE)
