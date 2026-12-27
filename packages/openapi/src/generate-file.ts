import { writeIfChanged } from "@trelon/cli";
import type { RouteManifest } from "@trelon/router/server";
import { createJiti } from "jiti";
import type { OpenAPIV3_1 } from "openapi-types";
import type ts from "typescript";

import { generateOpenApi } from "./generator.js";

export interface OpenApiBuildRequest {
  readonly jsonFile: string;
  readonly manifestFile: string;
  readonly serverFile?: string | undefined;
  readonly cwd: string;
  readonly pathPrefix?: string | undefined;
  readonly hasOnError?: boolean | undefined;
  readonly tsconfigPath?: string | undefined;
  readonly info: OpenAPIV3_1.InfoObject;
  readonly servers?: readonly OpenAPIV3_1.ServerObject[] | undefined;
  readonly securitySchemes?: Readonly<Record<string, OpenAPIV3_1.SecuritySchemeObject>> | undefined;
  readonly security?: readonly OpenAPIV3_1.SecurityRequirementObject[] | undefined;
}

/** Loads the generated manifest, builds the OpenAPI document, and writes `openapi.json`. */
export async function generateOpenApiFile(
  request: OpenApiBuildRequest,
  previousProgram?: ts.Program,
): Promise<ts.Program | undefined> {
  const jiti = createJiti(request.cwd, { moduleCache: false });
  const manifestMod = (await jiti.import(request.manifestFile)) as {
    routeManifest?: RouteManifest;
  };

  if (!manifestMod.routeManifest) return previousProgram;

  const { document, tsProgram } = await generateOpenApi({
    manifest: manifestMod.routeManifest,
    pathPrefix: request.pathPrefix,
    hasOnError: request.hasOnError,
    routesGenPath: request.manifestFile,
    serverFile: request.serverFile,
    cwd: request.cwd,
    tsconfigPath: request.tsconfigPath,
    previousProgram,
    info: request.info,
    servers: request.servers,
    securitySchemes: request.securitySchemes,
    security: request.security,
  });

  writeIfChanged(request.jsonFile, `${JSON.stringify(document, null, 2)}\n`);
  return tsProgram;
}
