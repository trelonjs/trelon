import type * as Monaco from "monaco-editor";

import type { Theme } from "./theme";
import { isGeneratedPath, isHiddenPath, vfs, type VfsEvent } from "./vfs";

/**
 * Monaco (editor core, language workers, and the TypeScript compiler inside
 * `ts.worker`) is a multi-megabyte dependency. It is loaded from jsDelivr at
 * runtime via the AMD build (`min/vs/loader.js` + `vs/editor/editor.main`)
 * instead of being bundled and served with the playground, so Vercel
 * bandwidth is not spent on it. The AMD build self-configures its workers:
 * `editor.main` installs a `MonacoEnvironment` whose blob-worker proxies
 * `importScripts` the versioned worker assets from the same CDN base.
 * `monaco-editor` remains a devDependency for its types only — nothing from
 * it is imported at runtime. Keep `MONACO_VERSION` in sync with the
 * `monaco-editor` version in package.json (enforced by tests).
 */
export const MONACO_VERSION = "0.58.0";
const MONACO_CDN_BASE = `https://cdn.jsdelivr.net/npm/monaco-editor@${MONACO_VERSION}`;
const MONACO_VS_PATH = `${MONACO_CDN_BASE}/min/vs`;
const MONACO_LOADER_URL = `${MONACO_VS_PATH}/loader.js`;

interface AmdRequire {
  config: (config: { paths: Record<string, string> }) => void;
  (dependencies: string[], onLoad: () => void, onError?: (error: unknown) => void): void;
}

interface MonacoWindow {
  require?: AmdRequire;
  monaco?: typeof Monaco;
}

function monacoWindow(): MonacoWindow {
  return window as unknown as MonacoWindow;
}

let monacoApi: typeof Monaco | null = null;
let monacoPromise: Promise<typeof Monaco> | null = null;
let loaderPromise: Promise<AmdRequire> | null = null;

function loadAmdLoader(): Promise<AmdRequire> {
  if (!loaderPromise) {
    loaderPromise = new Promise<AmdRequire>((resolve, reject) => {
      const existing = monacoWindow().require;
      if (existing) {
        resolve(existing);
        return;
      }
      const script = document.createElement("script");
      script.src = MONACO_LOADER_URL;
      script.async = true;
      script.onload = () => {
        const amdRequire = monacoWindow().require;
        if (amdRequire) {
          resolve(amdRequire);
        } else {
          loaderPromise = null;
          reject(new Error("Monaco AMD loader did not define `require`"));
        }
      };
      script.onerror = () => {
        loaderPromise = null;
        script.remove();
        reject(new Error(`Failed to load the Monaco loader from ${MONACO_LOADER_URL}`));
      };
      document.head.appendChild(script);
    });
  }
  return loaderPromise;
}

async function loadMonacoAmd(): Promise<typeof Monaco> {
  const amdRequire = await loadAmdLoader();
  amdRequire.config({ paths: { vs: MONACO_VS_PATH } });
  await new Promise<void>((resolve, reject) => {
    amdRequire(["vs/editor/editor.main"], resolve, reject);
  });
  const api = monacoWindow().monaco;
  if (!api) throw new Error("Monaco AMD build did not expose `window.monaco`");
  return api;
}

/** Loads Monaco from the CDN (once) and applies themes, TS defaults, and type libs. */
export function ensureMonaco(): Promise<typeof Monaco> {
  if (!monacoPromise) {
    monacoPromise = (async (): Promise<typeof Monaco> => {
      const api = await loadMonacoAmd();
      monacoApi = api;
      await configureMonaco(api);
      return api;
    })().catch((err: unknown) => {
      monacoPromise = null;
      monacoApi = null;
      throw err;
    });
  }
  return monacoPromise;
}

function requireMonaco(): typeof Monaco {
  if (!monacoApi) throw new Error("Monaco is not loaded yet; await `ensureMonaco()` first");
  return monacoApi;
}

async function configureMonaco(api: typeof Monaco): Promise<void> {
  const { typescript } = api;
  typescript.typescriptDefaults.setCompilerOptions({
    strict: true,
    target: typescript.ScriptTarget.ES2020,
    module: typescript.ModuleKind.ESNext,
    moduleResolution: typescript.ModuleResolutionKind.NodeJs,
    allowNonTsExtensions: true,
    noEmit: true,
    esModuleInterop: true,
    lib: ["es2020", "dom", "dom.iterable"],
  });
  typescript.typescriptDefaults.setEagerModelSync(true);
  typescript.typescriptDefaults.setInlayHintsOptions({
    includeInlayParameterNameHints: "literals",
    includeInlayParameterNameHintsWhenArgumentMatchesName: false,
    includeInlayFunctionParameterTypeHints: true,
    includeInlayVariableTypeHints: true,
    includeInlayPropertyDeclarationTypeHints: true,
    includeInlayFunctionLikeReturnTypeHints: true,
    includeInlayEnumMemberValueHints: true,
  });

  // Declaration files of trelon packages + hono + @standard-schema/spec + zod,
  // collected from the workspace at build time (see vite.config.ts). Loaded as
  // a separate chunk so the ~850 KB of .d.ts text stays out of the main bundle.
  const { default: trelonDts } = await import("virtual:trelon-dts");
  for (const [relativePath, content] of Object.entries(trelonDts)) {
    typescript.typescriptDefaults.addExtraLib(content, `file:///${relativePath}`);
  }

  api.editor.defineTheme("trelon-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6e6e73", fontStyle: "italic" },
      { token: "keyword", foreground: "fb923c" },
      { token: "string", foreground: "86efac" },
      { token: "number", foreground: "fdba74" },
      { token: "type.identifier", foreground: "93c5fd" },
      { token: "delimiter", foreground: "a1a1aa" },
    ],
    colors: {
      "editor.background": "#171717",
      "editor.foreground": "#ededed",
      "editorLineNumber.foreground": "#525252",
      "editorLineNumber.activeForeground": "#fb923c",
      "editorGutter.background": "#171717",
      "editorCursor.foreground": "#f97316",
      "editor.lineHighlightBackground": "#1f1f1f",
      "editor.selectionBackground": "#f9731633",
      "editor.inactiveSelectionBackground": "#f973161a",
      "editorIndentGuide.background1": "#262626",
      "editorIndentGuide.activeBackground1": "#404040",
      "editorWidget.background": "#1c1c1c",
      "editorWidget.border": "#2e2e2e",
      "editorSuggestWidget.foreground": "#ededed",
      "editorSuggestWidget.selectedBackground": "#f9731624",
      "editorSuggestWidget.selectedForeground": "#ffffff",
      "editorSuggestWidget.highlightForeground": "#fb923c",
      "editorSuggestWidget.focusHighlightForeground": "#fb923c",
      "editorSuggestWidgetStatus.foreground": "#8f8f8f",
      "editorHoverWidget.background": "#1b1b1b",
      "editorHoverWidget.border": "#2e2e2e",
      "editorHoverWidget.foreground": "#ededed",
      "editorInlayHint.background": "#262626",
      "editorInlayHint.foreground": "#a1a1aa",
      "scrollbarSlider.background": "#ffffff18",
      "scrollbarSlider.hoverBackground": "#ffffff28",
      "scrollbarSlider.activeBackground": "#ffffff38",
    },
  });

  api.editor.defineTheme("trelon-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "8e8e93", fontStyle: "italic" },
      { token: "keyword", foreground: "c2410c" },
      { token: "string", foreground: "15803d" },
      { token: "number", foreground: "b45309" },
      { token: "type.identifier", foreground: "0369a1" },
    ],
    colors: {
      "editor.background": "#ffffff",
      "editor.foreground": "#171717",
      "editorLineNumber.foreground": "#a3a3a3",
      "editorLineNumber.activeForeground": "#ea580c",
      "editorGutter.background": "#ffffff",
      "editorCursor.foreground": "#ea580c",
      "editor.lineHighlightBackground": "#f7f7f8",
      "editor.selectionBackground": "#f973162b",
      "editor.inactiveSelectionBackground": "#f9731614",
      "editorIndentGuide.background1": "#eeeeee",
      "editorIndentGuide.activeBackground1": "#d4d4d4",
      "editorWidget.background": "#ffffff",
      "editorWidget.border": "#e4e4e7",
      "editorSuggestWidget.foreground": "#171717",
      "editorSuggestWidget.selectedBackground": "#ff7f041c",
      "editorSuggestWidget.selectedForeground": "#0a0a0b",
      "editorSuggestWidget.highlightForeground": "#ea580c",
      "editorSuggestWidget.focusHighlightForeground": "#ea580c",
      "editorSuggestWidgetStatus.foreground": "#737373",
      "editorHoverWidget.background": "#ffffff",
      "editorHoverWidget.border": "#e4e4e7",
      "editorHoverWidget.foreground": "#171717",
      "editorInlayHint.background": "#f4f4f5",
      "editorInlayHint.foreground": "#52525b",
    },
  });
}

export const MONACO_THEMES: Record<Theme, string> = {
  dark: "trelon-dark",
  light: "trelon-light",
};

export function languageOf(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return "typescript";
    case "js":
    case "mjs":
    case "jsx":
      return "javascript";
    case "json":
      return "json";
    case "css":
      return "css";
    case "html":
      return "html";
    case "md":
      return "markdown";
    default:
      return "plaintext";
  }
}

const models = new Map<string, Monaco.editor.ITextModel>();

export function getModel(path: string): Monaco.editor.ITextModel | undefined {
  return models.get(path);
}

/** Creates (or reuses) the Monaco model for a VFS path and wires editor edits back into the VFS. */
export function ensureModel(path: string): Monaco.editor.ITextModel {
  const api = requireMonaco();
  const existing = models.get(path);
  if (existing) return existing;
  const content = vfs.read(path) ?? "";
  const model = api.editor.createModel(content, languageOf(path), api.Uri.parse(`file://${path}`));
  model.updateOptions({ tabSize: 2 });
  model.onDidChangeContent(() => {
    if (isGeneratedPath(path)) return;
    const value = model.getValue();
    if (vfs.read(path) !== value) vfs.write(path, value, "editor");
  });
  models.set(path, model);
  return model;
}

/** Loads Monaco (if needed) and creates models for every current VFS file. */
export async function ensureAllModels(): Promise<void> {
  await ensureMonaco();
  for (const path of vfs.list()) ensureModel(path);
}

let pumpTimer: number | undefined;

/**
 * Nudges a re-validate-all pass in the DiagnosticsAdapter so manifest updates
 * refresh markers on route files that did not change themselves.
 */
export function pumpDiagnostics(): void {
  if (!monacoApi) return;
  const { typescript } = monacoApi;
  window.clearTimeout(pumpTimer);
  pumpTimer = window.setTimeout(() => {
    typescript.typescriptDefaults.setDiagnosticsOptions(
      typescript.typescriptDefaults.getDiagnosticsOptions(),
    );
  }, 400);
}

/**
 * VFS -> Monaco model sync. Internal `/.trelon/routes.gen.ts` is kept synced
 * as a hidden model so TS cross-file inference works without exposing it in UI.
 */
export function startModelSync(onUnlink?: (path: string) => void): () => void {
  let disposed = false;
  const apply = (event: VfsEvent): void => {
    if (event.type === "add") {
      if (monacoApi) {
        ensureModel(event.path);
      } else {
        void ensureMonaco()
          .then(() => {
            if (!disposed && vfs.has(event.path)) ensureModel(event.path);
          })
          .catch(() => undefined);
      }
    } else if (event.type === "change") {
      if (event.origin !== "editor") {
        const model = models.get(event.path);
        const content = vfs.read(event.path) ?? "";
        if (model && model.getValue() !== content) model.setValue(content);
      }
    } else {
      const model = models.get(event.path);
      models.delete(event.path);
      model?.dispose();
      if (!event.movedTo && !isHiddenPath(event.path)) onUnlink?.(event.path);
    }
    if (event.origin !== "editor") pumpDiagnostics();
  };
  const stopWatch = vfs.watch(apply);
  return () => {
    disposed = true;
    stopWatch();
  };
}

export interface EditorDiagnostic {
  path: string;
  line: number;
  column: number;
  message: string;
  severity: "error" | "warning";
}

export interface IDisposableLike {
  dispose(): void;
}

/** Returns user-facing diagnostics (errors & warnings, excluding hidden generated files). */
export function markerList(): EditorDiagnostic[] {
  if (!monacoApi) return [];
  const { editor, MarkerSeverity } = monacoApi;
  const out: EditorDiagnostic[] = [];
  for (const marker of editor.getModelMarkers({})) {
    const path = marker.resource?.path ?? "";
    if (!path || isHiddenPath(path)) continue;
    if (marker.severity !== MarkerSeverity.Error && marker.severity !== MarkerSeverity.Warning) {
      continue;
    }
    out.push({
      path,
      line: marker.startLineNumber,
      column: marker.startColumn,
      message: marker.message,
      severity: marker.severity === MarkerSeverity.Error ? "error" : "warning",
    });
  }
  out.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "error" ? -1 : 1;
    if (a.path !== b.path) return a.path < b.path ? -1 : 1;
    return a.line - b.line || a.column - b.column;
  });
  return out;
}

export function watchMarkers(callback: () => void): IDisposableLike {
  if (!monacoApi) return { dispose: () => undefined };
  return monacoApi.editor.onDidChangeMarkers(callback);
}

/** Intercepts Cmd/Ctrl+click navigation so go-to-definition switches VFS files (ignoring hidden files). */
export function registerOpenFile(
  open: (path: string, line?: number, column?: number) => boolean,
): IDisposableLike {
  let disposed = false;
  let disposable: IDisposableLike | null = null;
  void ensureMonaco()
    .then((api) => {
      if (disposed) return;
      disposable = api.editor.registerEditorOpener({
        openCodeEditor: (_source, resource, selectionOrPosition) => {
          const path = decodeURIComponent(resource.path);
          if (isHiddenPath(path)) return false;
          const line =
            selectionOrPosition && "startLineNumber" in selectionOrPosition
              ? selectionOrPosition.startLineNumber
              : selectionOrPosition?.lineNumber;
          const column =
            selectionOrPosition && "startColumn" in selectionOrPosition
              ? selectionOrPosition.startColumn
              : selectionOrPosition?.column;
          return open(path, line, column);
        },
      });
    })
    .catch(() => undefined);
  return {
    dispose: () => {
      disposed = true;
      disposable?.dispose();
      disposable = null;
    },
  };
}

/**
 * Monaco measures glyph widths once at editor creation. The editor font loads
 * asynchronously (`font-display: swap`), so first measurements can come from
 * the fallback font — the symptom is a caret, selection, and typed text drawn
 * at drifting offsets (most visible on Windows at 125–150% display scaling).
 * Re-measuring after the real font settles realigns them.
 */
export function remeasureFontsWhenLoaded(): void {
  if (!monacoApi) return;
  const fonts = document.fonts;
  const remeasure = (): void => monacoApi?.editor.remeasureFonts();
  // `fonts.ready` alone can resolve before the editor's first render triggers
  // the fetch, so request the family explicitly and re-measure on each settle.
  for (const style of ["400", "italic", "700"]) {
    void fonts.load(`${style} 13.5px "JetBrains Mono"`).then(remeasure);
  }
  fonts.ready.then(remeasure);
  fonts.addEventListener("loadingdone", remeasure);
}
