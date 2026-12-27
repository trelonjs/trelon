import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";

import { isHiddenPath, pathError, vfs } from "./vfs";

const STATE_VERSION = 3;
const SOFT_LIMIT = 8_000;
const HARD_LIMIT = 32_000;

export interface PersistedState {
  files: Record<string, string>;
  active: string | null;
  /** Template the project came from, when the hash carries one. */
  template?: string;
}

/** Filled in by App so the hash snapshot includes the current active file. */
let activePathProvider: () => string | null = () => null;

export function setActivePathProvider(provider: () => string | null): void {
  activePathProvider = provider;
}

/** Filled in by App so the hash snapshot includes the active template id. */
let templateProvider: () => string | null = () => null;

export function setTemplateProvider(provider: () => string | null): void {
  templateProvider = provider;
}

function serialize(
  files: Record<string, string>,
  active: string | null,
  template?: string | null,
): unknown {
  return {
    v: STATE_VERSION,
    files,
    active,
    ...(typeof template === "string" && template ? { template } : {}),
  };
}

export function encodeState(
  files: Record<string, string>,
  active: string | null,
  template?: string | null,
): string {
  return compressToEncodedURIComponent(JSON.stringify(serialize(files, active, template)));
}

export function decode(encoded: string): PersistedState | null {
  if (!encoded) return null;
  let data: unknown;
  try {
    const json = decompressFromEncodedURIComponent(encoded);
    if (!json) return null;
    data = JSON.parse(json);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const state = data as { v?: unknown; files?: unknown; active?: unknown; template?: unknown };
  if (state.v !== STATE_VERSION || !state.files || typeof state.files !== "object") return null;

  const files: Record<string, string> = {};
  for (const [path, content] of Object.entries(state.files)) {
    if (typeof content !== "string") return null;
    if (pathError(path) !== null) return null;
    if (!isHiddenPath(path)) files[path] = content;
  }

  const active =
    typeof state.active === "string" &&
    !isHiddenPath(state.active) &&
    files[state.active] !== undefined
      ? state.active
      : null;

  const template =
    typeof state.template === "string" && state.template ? state.template : undefined;

  return {
    files,
    active: active ?? Object.keys(files).sort()[0] ?? null,
    ...(template ? { template } : {}),
  };
}

/** True when the last write exceeded the ~8 KB share warning (non-blocking). */
let oversized = false;
const oversizedListeners = new Set<(value: boolean) => void>();

function setOversized(next: boolean): void {
  if (oversized === next) return;
  oversized = next;
  for (const listener of oversizedListeners) listener(oversized);
}

export function isOversized(): boolean {
  return oversized;
}

export function subscribeOversized(listener: (value: boolean) => void): () => void {
  oversizedListeners.add(listener);
  return () => {
    oversizedListeners.delete(listener);
  };
}

export type HashWriteStatus = "ok" | "soft-limit" | "hard-limit";

let lastHash = "";

/**
 * The hash is the only persisted state. Debounced by the caller.
 * replaceState (no history entries, no hashchange noise).
 */
export function writeHash(): HashWriteStatus {
  const active = activePathProvider();
  const safeActive = active && !isHiddenPath(active) ? active : null;
  const encoded = encodeState(vfs.userSnapshot(), safeActive, templateProvider());
  if (encoded.length > HARD_LIMIT) {
    setOversized(true);
    // Leave the last written hash untouched: it stays the restorable state.
    return "hard-limit";
  }
  const softExceeded = encoded.length > SOFT_LIMIT;
  setOversized(softExceeded);
  const target = `#${encoded}`;
  if (location.hash !== target) {
    lastHash = target;
    history.replaceState(null, "", target);
  }
  return softExceeded ? "soft-limit" : "ok";
}

/** Initial state: the URL hash, then the starter project. */
export function loadInitial(): PersistedState {
  return (
    decode(location.hash.slice(1)) ?? {
      files: {},
      active: null,
    }
  );
}

/**
 * Hash-driven rehydration. `null` means the hash is corrupt/foreign: the app
 * treats it as "keep the current project and rewrite the hash" (see App).
 */
export function onExternalHash(callback: (state: PersistedState | null) => void): () => void {
  const listener = (): void => {
    if (location.hash === lastHash) return;
    callback(decode(location.hash.slice(1)));
  };
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
}
