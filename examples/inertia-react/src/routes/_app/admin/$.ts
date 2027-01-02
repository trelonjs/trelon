import { share } from "@trelon/inertia";
import { t } from "@trelon/router";

export default t.layout("/_app/admin/*").use(share(() => ({ section: "admin" })));
