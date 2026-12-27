// @ts-nocheck
import { FastResponse, serve } from "@trelon/router/server/serve";
import trelonApp from "../server.js";

globalThis.Response = FastResponse;
export const fetch = (req) => trelonApp.fetch(req);
export default { fetch };
serve({ fetch });
