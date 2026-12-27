// @ts-nocheck
import { FastResponse, serve } from "@trelon/router/server/serve";
import { app as trelonApp } from "./routes.gen.js";

globalThis.Response = FastResponse;

const handler = trelonApp;

export { trelonApp as app };
export default handler;
serve(handler);
