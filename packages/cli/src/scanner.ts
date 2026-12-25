import { readdirSync, readFileSync, writeFileSync } from "node:fs";

import { parseSync } from "oxc-parser";
import { join, relative, resolve } from "pathe";

import {
  compareBySegments,
  deriveCanonicalUrl,
  deriveLayoutInfo,
  HTTP_VERBS,
  isIgnoredPath,
  parseFilePath,
  type ParsedFilePath,
} from "./paths.js";
import { layoutStub, routeStub } from "./scaffold.js";
import type {
  DiscoveredLayout,
  DiscoveredRoute,
  ExpectedExport,
  ScanDiagnostic,
  ScanResult,
} from "./scan-types.js";

export type {
  DiscoveredLayout,
  DiscoveredRoute,
  ExpectedExport,
  ScanDiagnostic,
  ScanResult,
} from "./scan-types.js";

export interface ScanOptions {
  routesDir: string;
  cwd?: string | undefined;
  /** Fill empty route and layout files with starter stubs. */
  scaffold?: boolean | undefined;
  /** Auto-fix mismatched route/layout paths and HTTP verbs. */
  fix?: boolean | undefined;
}

const NOT_A_LAYOUT_HINT =
  'Non-verb files that are not layouts must be prefixed with "-" to be ignored.';

const layoutUnderscoreDiagnostic = (filePath: string): ScanDiagnostic => ({
  filePath,
  message: `Invalid layout file "${filePath}": Layout files cannot have trailing underscores. Layout breakout syntax ("segment_") is strictly reserved for routes. For parallel layout chains, use pathless layout groups (e.g. "_auth.ts", "_public.ts").`,
});

interface RootCall {
  method: string;
  methodNode: any;
  args: any[];
}

interface TextEdit {
  start: number;
  end: number;
  replacement: string;
}

/** Walks `t.get("/x").use(...).handler(...)` down to the root `t.get("/x")` call. */
function findRootCall(node: any): RootCall | null {
  for (let current = node; current?.type === "CallExpression"; current = current.callee.object) {
    const { callee } = current;
    if (callee.type === "Identifier") {
      return { method: callee.name, methodNode: null, args: current.arguments };
    }
    if (callee.type !== "MemberExpression") return null;
    if (callee.object.type === "Identifier" && callee.object.name === "t") {
      return { method: callee.property.name, methodNode: callee.property, args: current.arguments };
    }
  }
  return null;
}

function staticString(arg: any): string | null {
  if (arg?.type === "Literal" && typeof arg.value === "string") return arg.value;
  if (arg?.type === "TemplateLiteral" && arg.expressions.length === 0)
    return arg.quasis[0].value.raw;
  return null;
}

function applyEdits(source: string, edits: TextEdit[]): string {
  let output = source;
  for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
    output = output.slice(0, edit.start) + edit.replacement + output.slice(edit.end);
  }
  return output;
}

function inspectAst(
  filePath: string,
  content: string,
  expected: ExpectedExport,
  fix: boolean,
): { diagnostics: ScanDiagnostic[]; fixedContent: string | null } {
  const fail = (message: string) => ({ diagnostics: [{ filePath, message }], fixedContent: null });

  const { program, errors } = parseSync(filePath, content);
  if (errors.length > 0) {
    return {
      diagnostics: errors.map((err) => ({ filePath, message: `Parse error: ${err.message}` })),
      fixedContent: null,
    };
  }

  const isRoute = expected.kind === "route";
  const noun = isRoute ? "route" : "layout";
  const expectedPath = isRoute ? expected.canonicalPath : expected.layoutId;
  const verb = isRoute ? expected.verb : "layout";
  const example = isRoute ? `t.${verb}("${expectedPath}")` : "t.layout(...)";
  const hint = isRoute ? "" : ` ${NOT_A_LAYOUT_HINT}`;

  const exported = program.body.find(
    (node: any) => node.type === "ExportDefaultDeclaration",
  ) as any;
  if (!exported) {
    return fail(
      `Missing default export in ${noun} file "${filePath}". ${isRoute ? "Route files must export default a route definition" : "Layout files must export default a layout definition"} (e.g. "export default ${example}${isRoute ? ".handler(...)" : ""}").${hint}`,
    );
  }

  let declaration = exported.declaration;
  if (declaration.type === "Identifier") {
    const variable = program.body
      .flatMap((node: any) => (node.type === "VariableDeclaration" ? node.declarations : []))
      .find((d: any) => d.id.type === "Identifier" && d.id.name === declaration.name);
    declaration = variable?.init ?? declaration;
  }

  const root = findRootCall(declaration);
  if (!root) {
    return fail(
      `Invalid default export in ${noun} file "${filePath}". Expected "export default ${example}${isRoute ? "..." : ""}".${hint}`,
    );
  }

  const actual = root.method.toLowerCase();
  const verbMatches = isRoute ? actual === verb : actual === "layout";
  if (!verbMatches && (!isRoute || !HTTP_VERBS.has(actual))) {
    return fail(
      isRoute
        ? `Mismatched HTTP method in "${filePath}": File name specifies verb ".${verb}", but default export defines "t.${actual}(...)". Expected "export default ${example}...".`
        : `Invalid default export in layout file "${filePath}": Layout files must export default "t.layout(...)". Found "t.${actual}(...)".${hint}`,
    );
  }

  const passedPath = staticString(root.args[0]);
  const Noun = isRoute ? "Route" : "Layout";
  const edits: TextEdit[] = [];
  const diagnostics: ScanDiagnostic[] = [];

  if (passedPath === null) {
    if (fix && root.args[0]) {
      edits.push({
        start: root.args[0].start,
        end: root.args[0].end,
        replacement: JSON.stringify(expectedPath),
      });
      console.warn(
        `[trelon] Replaced dynamic ${noun} path in "${filePath}" with ${JSON.stringify(expectedPath)}. Any referenced variable may now be unused.`,
      );
    } else {
      return fail(
        `${Noun} definition in "${filePath}" must provide a static string path argument matching canonical ${isRoute ? "URL" : "layout pattern"} "${expectedPath}" (e.g. "${isRoute ? example : `t.layout("${expectedPath}")`}").`,
      );
    }
  }

  if (!verbMatches) {
    if (fix && root.methodNode) {
      edits.push({ start: root.methodNode.start, end: root.methodNode.end, replacement: verb });
      if (verb === "any" && root.args.length === 1) {
        edits.push({
          start: root.args[0].end,
          end: root.args[0].end,
          replacement: `, [${JSON.stringify(actual.toUpperCase())}]`,
        });
      } else if (actual === "any" && root.args.length >= 2) {
        const trailingComma = content.slice(root.args[1].end).match(/^\s*,/)?.[0].length ?? 0;
        edits.push({
          start: root.args[0].end,
          end: root.args[1].end + trailingComma,
          replacement: "",
        });
      }
    } else {
      return fail(
        `Mismatched HTTP method in "${filePath}": File name specifies verb ".${verb}", but default export defines "t.${actual}(...)". Expected "export default ${example}...".`,
      );
    }
  }

  if (passedPath !== null && passedPath !== expectedPath) {
    if (fix) {
      edits.push({
        start: root.args[0].start,
        end: root.args[0].end,
        replacement: JSON.stringify(expectedPath),
      });
    } else if (passedPath.includes("$")) {
      diagnostics.push({
        filePath,
        message: `${Noun} definition in "${filePath}" contains filesystem tokens like "$param" ("${passedPath}"). Expected canonical URL pattern (e.g. "${expectedPath}").`,
      });
    } else {
      diagnostics.push({
        filePath,
        message: `Mismatched ${noun} path in "${filePath}": Expected path pattern "${expectedPath}" derived from filesystem, but received "${passedPath}".`,
      });
    }
  }

  if (isRoute && verb === "any" && actual === "any" && root.args.length < 2) {
    if (fix) {
      edits.push({
        start: root.args[0].end,
        end: root.args[0].end,
        replacement: `, ["GET", "POST"]`,
      });
    } else {
      diagnostics.push({
        filePath,
        message: `Route definition for "t.any" in "${filePath}" must provide an array of HTTP methods as the second argument (e.g. 't.any("${expectedPath}", ["GET", "POST"])').`,
      });
    }
  }

  return { diagnostics, fixedContent: edits.length > 0 ? applyEdits(content, edits) : null };
}

/** Checks that the file's default export is the builder call its filename promises. */
export function validateAst(
  filePath: string,
  content: string,
  expected: ExpectedExport,
): ScanDiagnostic[] {
  return inspectAst(filePath, content, expected, false).diagnostics;
}

interface SourceFile {
  filePath: string;
  absolutePath: string;
  parsed: ParsedFilePath;
}

/** Lists route and layout candidates in a stable, directory-first order. */
function discoverFiles(routesDir: string): SourceFile[] {
  let entries;
  try {
    entries = readdirSync(routesDir, { recursive: true, withFileTypes: true });
  } catch {
    return []; // routes directory may not exist yet
  }

  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((absolutePath) => ({ absolutePath, filePath: relative(routesDir, absolutePath) }))
    .filter(({ filePath }) => !isIgnoredPath(filePath))
    .flatMap((file) => {
      const parsed = parseFilePath(file.filePath);
      return parsed ? [{ ...file, parsed }] : [];
    })
    .sort((a, b) => compareBySegments(a.filePath, b.filePath));
}

function readSource(file: SourceFile, scaffold: boolean, stub: () => string): string {
  const content = readFileSync(file.absolutePath, "utf-8");
  if (!scaffold || content.trim().length > 0) return content;
  const generated = stub();
  writeFileSync(file.absolutePath, generated, "utf-8");
  return generated;
}

function findDuplicates<T extends { filePath: string }>(
  items: T[],
  keyOf: (item: T) => string,
  describe: (key: string, first: T, duplicate: T) => string,
): ScanDiagnostic[] {
  const seen = new Map<string, T>();
  const diagnostics: ScanDiagnostic[] = [];
  for (const item of items) {
    const key = keyOf(item);
    const first = seen.get(key);
    if (first) diagnostics.push({ filePath: item.filePath, message: describe(key, first, item) });
    else seen.set(key, item);
  }
  return diagnostics;
}

export function scanRoutes(options: ScanOptions): ScanResult {
  const routesDir = resolve(options.cwd ?? process.cwd(), options.routesDir);
  const scaffold = Boolean(options.scaffold);
  const fix = Boolean(options.fix);

  const routes: DiscoveredRoute[] = [];
  const layouts: DiscoveredLayout[] = [];
  const diagnostics: ScanDiagnostic[] = [];

  const check = (file: SourceFile, content: string, expected: ExpectedExport) => {
    const inspected = inspectAst(file.filePath, content, expected, fix);
    if (inspected.fixedContent !== null) {
      writeFileSync(file.absolutePath, inspected.fixedContent, "utf-8");
    }
    diagnostics.push(...inspected.diagnostics);
  };

  for (const file of discoverFiles(routesDir)) {
    const { filePath, absolutePath, parsed } = file;

    if (parsed.verb === null && parsed.stem.endsWith("_")) {
      diagnostics.push(layoutUnderscoreDiagnostic(filePath));
      continue;
    }

    try {
      if (parsed.verb !== null) {
        const { canonicalPath, hierarchySegments } = deriveCanonicalUrl(parsed.dir, parsed.stem);
        const content = readSource(file, scaffold, () => routeStub(parsed.verb!, canonicalPath));
        check(file, content, { kind: "route", verb: parsed.verb, canonicalPath });
        routes.push({
          filePath,
          absolutePath,
          method: parsed.verb.toUpperCase(),
          canonicalPath,
          segmentHierarchy: hierarchySegments,
        });
      } else {
        const layout = deriveLayoutInfo(parsed.dir, parsed.stem);
        const content = readSource(file, scaffold, () => layoutStub(layout.layoutId));
        check(file, content, { kind: "layout", layoutId: layout.layoutId });
        layouts.push({ filePath, absolutePath, ...layout });
      }
    } catch (err) {
      diagnostics.push({ filePath, message: (err as Error).message });
    }
  }

  diagnostics.push(
    ...findDuplicates(
      layouts,
      (layout) => layout.targetSegment,
      (segment, first, duplicate) =>
        `Layout collision detected: Multiple layouts defined for segment "${segment || "/"}": "${first.filePath}" and "${duplicate.filePath}". Sibling layouts (e.g. admin.ts) and nested layouts (e.g. admin/$.ts) are mutually exclusive.`,
    ),
    ...findDuplicates(
      routes,
      (route) => `${route.method} ${route.canonicalPath}`,
      (key, first, duplicate) =>
        `Route collision detected: Method and path "${key}" is defined in multiple files: "${first.filePath}" and "${duplicate.filePath}". Conflicting route patterns must be resolved.`,
    ),
  );

  return { routes, layouts, diagnostics };
}
