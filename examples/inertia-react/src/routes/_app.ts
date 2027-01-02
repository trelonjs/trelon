import { inertia, share } from "@trelon/inertia";
import { t } from "@trelon/router";

export default t
  .layout("/_app/*")
  .use(inertia())
  .use(
    share(() => ({
      auth: {
        user: { id: 1, name: "Kazi" },
      },
    })),
  );
