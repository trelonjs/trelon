// @ts-nocheck
import { FastResponse, serve } from "srvx";
import trelonApp from "../server.js";

globalThis.Response = FastResponse;
export const fetch = (req) => trelonApp.fetch(req);
export default { fetch };
serve({ fetch });
