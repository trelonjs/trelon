// @ts-nocheck
import { FastResponse, serve } from "@trelon/runtime/serve";
import { app as trelonApp } from "./routes.gen.js";
import { mountFetchHost } from "@trelon/runtime/serve";
import hostEntry from "../server.js";

mountFetchHost(trelonApp, hostEntry);

globalThis.Response = FastResponse;

export { trelonApp as app };
serve(trelonApp);
