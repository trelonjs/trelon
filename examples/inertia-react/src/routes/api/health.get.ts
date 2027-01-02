import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/api/health").handler(() => json({ status: "ok" }));
