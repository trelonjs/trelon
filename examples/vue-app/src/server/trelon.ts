import { defineTrelon } from "@trelon/router";

import { context } from "./context.js";

export default defineTrelon().basePath("/api").context(context);
