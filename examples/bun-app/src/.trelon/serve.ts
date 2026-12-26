// @ts-nocheck
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { FastResponse, serve } from "@trelon/router/server/serve";
import { app as trelonApp } from "./routes.gen.js";

globalThis.Response = FastResponse;

const handler = trelonApp;

export { trelonApp as app };
export default handler;
if (typeof process !== "undefined" && process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  serve(handler);
}
