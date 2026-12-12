// @ts-nocheck
import { FastResponse, serve } from "@trelon/runtime/serve";
import { app as trelonApp } from "./routes.gen";

globalThis.Response = FastResponse;

export { trelonApp as app };
serve(trelonApp);
