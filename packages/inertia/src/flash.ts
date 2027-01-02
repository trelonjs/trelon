import { generateCookie, generateSignedCookie } from "hono/cookie";
import { parseSigned } from "hono/utils/cookie";

const COOKIE = "__trelon_inertia_flash";
const LIMIT = 4096;
const attributes = { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 60 } as const;

type Fields = Record<string, unknown>;
interface FlashPayload {
  errors?: Fields;
  flash?: Fields;
}

export async function readFlashCookie(
  headers: Headers,
  secret: string,
): Promise<FlashPayload | undefined> {
  const header = headers.get("cookie");
  if (!header?.includes(`${COOKIE}=`)) return;

  const signed = await parseSigned(header, secret, COOKIE);
  const raw = signed[COOKIE];
  if (!raw) return;

  const data: unknown = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  if (typeof data === "object" && data !== null && !Array.isArray(data)) return data;
}

export async function createFlashSetCookie(
  kind: "errors" | "flash",
  fields: Fields,
  secret: string,
  secure: boolean,
  bag?: string,
): Promise<string> {
  const options = { ...attributes, secure };
  const serialize = (values: Fields) =>
    JSON.stringify({ [kind]: bag ? { [bag]: values } : values });
  const sign = (json: string) =>
    generateSignedCookie(COOKIE, Buffer.from(json).toString("base64url"), secret, options);

  const json = serialize(fields);
  if (Buffer.byteLength(json) <= (LIMIT * 3) / 4) {
    const cookie = await sign(json);
    if (cookie.length <= LIMIT) return cookie;
  }

  // Hono percent-encodes the 44-character Base64 signature after the separator.
  const overhead = generateCookie(COOKIE, "", options).length + 1 + 44 * 3;
  let remaining = Math.floor(((LIMIT - overhead) * 3) / 4) - Buffer.byteLength(serialize({}));
  const kept: Fields = Object.create(null);
  let comma = 0;
  for (const [key, value] of Object.entries(fields)) {
    const entry = JSON.stringify({ [key]: value });
    if (entry === "{}") continue;
    const bytes = Buffer.byteLength(entry) - 2 + comma;
    if (bytes > remaining) continue;
    kept[key] = value;
    remaining -= bytes;
    comma = 1;
  }

  const cookie = await sign(serialize(kept));
  if (cookie.length > LIMIT)
    throw new Error("[trelon/inertia] Flash cookie exceeds 4096 bytes. Check the error bag name.");
  return cookie;
}

export function clearFlashSetCookie(secure: boolean): string {
  return generateCookie(COOKIE, "", { ...attributes, secure, maxAge: 0 });
}
