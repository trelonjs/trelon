import { generateCookie, generateSignedCookie } from "hono/cookie";
import { parseSigned } from "hono/utils/cookie";

const COOKIE = "__trelon_inertia_flash";
const LIMIT = 4096;
const attributes = { path: "/", httpOnly: true, sameSite: "Lax", maxAge: 60 } as const;

type Fields = Record<string, unknown>;
interface FlashPayload {
  errors?: Fields | undefined;
  flash?: Fields | undefined;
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
  { errors, flash }: FlashPayload,
  secret: string,
  secure: boolean,
  bag?: string,
): Promise<string> {
  const options = { ...attributes, secure };
  const serialize = (errors: Fields | undefined, flash: Fields | undefined) =>
    JSON.stringify({ errors: bag && errors ? { [bag]: errors } : errors, flash });
  const sign = (json: string) =>
    generateSignedCookie(COOKIE, Buffer.from(json).toString("base64url"), secret, options);

  const json = serialize(errors, flash);
  if (Buffer.byteLength(json) <= (LIMIT * 3) / 4) {
    const cookie = await sign(json);
    if (cookie.length <= LIMIT) return cookie;
  }

  // Hono percent-encodes the 44-character Base64 signature after the separator.
  const overhead = generateCookie(COOKIE, "", options).length + 1 + 44 * 3;
  const keptErrors: Fields | undefined = errors && Object.create(null);
  const keptFlash: Fields | undefined = flash && Object.create(null);
  let remaining =
    Math.floor(((LIMIT - overhead) * 3) / 4) - Buffer.byteLength(serialize(keptErrors, keptFlash));

  function keepFields(fields: Fields, kept: Fields) {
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
  }

  if (errors && keptErrors) keepFields(errors, keptErrors);
  if (flash && keptFlash) keepFields(flash, keptFlash);
  const cookie = await sign(serialize(keptErrors, keptFlash));
  if (cookie.length > LIMIT)
    throw new Error("[trelon/inertia] Flash cookie exceeds 4096 bytes. Check the error bag name.");
  return cookie;
}

export function clearFlashSetCookie(secure: boolean): string {
  return generateCookie(COOKIE, "", { ...attributes, secure, maxAge: 0 });
}
