// @ts-nocheck
import { FastResponse, serve, mountFetchHost } from "@trelon/router/server/serve";
import { app as trelonApp } from "./routes.gen.js";
import hostEntry from "../server.js";

mountFetchHost(trelonApp, hostEntry);

globalThis.Response = FastResponse;

const handler = trelonApp;

export { trelonApp as app };
export default handler;
serve(handler);
