// @ts-nocheck
import { FastResponse, serve } from "@trelon/router/server/serve";
import { app as trelonApp } from "./routes.gen.js";
import { mountFetchHost } from "@trelon/router/server/serve";
import hostEntry from "../server.js";

mountFetchHost(trelonApp, hostEntry);

globalThis.Response = FastResponse;

export { trelonApp as app };
serve(trelonApp);
