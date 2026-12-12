import { t } from "@trelon/router";
import { json } from "@trelon/router/reply";

export default t.get("/secure/ping").handler(({ state }) => json({ sub: state.jwtPayload.sub }));
