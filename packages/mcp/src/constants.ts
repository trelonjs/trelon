export const MCP_META_KEY = "@trelon/mcp" as const;
export const OPENAPI_META_KEY = "@trelon/openapi" as const;

export const DEFAULT_MCP_PATH = "/.mcp" as const;
export const DEFAULT_SERVER_NAME = "trelon-api" as const;
export const DEFAULT_SERVER_VERSION = "1.0.0" as const;

export const NO_CONTENT_STATUSES = new Set([204, 304]);

export const DEFAULT_FORWARD_HEADERS = ["authorization", "cookie", "accept-language"] as const;
