import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/ping").handler(() => json({ pong: true, from: "trelon" }));
