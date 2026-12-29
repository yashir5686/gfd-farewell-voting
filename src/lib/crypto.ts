import crypto from "crypto";

const RECEIPT_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function hmacSha256Hex(secret: string, value: string): string {
  return crypto.createHmac("sha256", secret).update(value).digest("hex");
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates an opaque signed token: `<randomHex>.<hmacHex>`
 */
export function createSignedToken(secret: string, bytes = 24): string {
  const raw = crypto.randomBytes(bytes).toString("hex");
  const sig = hmacSha256Hex(secret, raw);
  return `${raw}.${sig}`;
}

/**
 * Verifies a `<payload>.<hmacHex>` token using constant-time equality.
 * Returns the raw payload if valid, or null if tampered/invalid.
 */
export function verifySignedToken(secret: string, token: string | null | undefined): string | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [raw, sig] = parts;
  if (!raw || !sig || !/^[a-f0-9]+$/i.test(raw) || !/^[a-f0-9]{64}$/i.test(sig)) {
    return null;
  }
  const expected = hmacSha256Hex(secret, raw);
  return timingSafeEqualStr(sig.toLowerCase(), expected.toLowerCase()) ? raw : null;
}

/**
 * Creates a signed JSON session payload token (used for local dev admin auth).
 */
export function signJsonPayload(secret: string, payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyJsonPayload<T extends Record<string, unknown>>(
  secret: string,
  token: string | null | undefined
): T | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac("sha256", secret).update(encoded).digest("base64url");
  if (!timingSafeEqualStr(sig, expected)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function hashIpAddress(secret: string, ip: string | null): string | null {
  if (!ip) return null;
  const normalized = ip.trim().toLowerCase();
  if (!normalized || normalized === "unknown") return null;
  return hmacSha256Hex(secret, `ip:${normalized}`);
}

export function hashUserAgent(secret: string, ua: string | null): string | null {
  if (!ua) return null;
  const normalized = ua.trim().slice(0, 512);
  if (!normalized) return null;
  return hmacSha256Hex(secret, `ua:${normalized}`);
}

export function hashFingerprint(secret: string, fingerprint: string | null | undefined): string | null {
  if (!fingerprint || typeof fingerprint !== "string") return null;
  const cleaned = fingerprint.trim();
  if (cleaned.length < 8 || cleaned.length > 256) return null;
  return hmacSha256Hex(secret, `fp:${cleaned}`);
}

export function generateReceiptCode(): string {
  const pick = (len: number) => {
    const buf = crypto.randomBytes(len);
    let out = "";
    for (let i = 0; i < len; i++) {
      out += RECEIPT_ALPHABET[buf[i] % RECEIPT_ALPHABET.length];
    }
    return out;
  };
  return `GFD-${pick(4)}-${pick(4)}`;
}

export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPasswordScrypt(password: string, stored: string): boolean {
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return timingSafeEqualStr(derived, hashHex);
}

/**
 * Extracts client IP safely from standard proxy headers.
 * Takes the first valid hop from x-forwarded-for or platform headers.
 */
export function extractClientIp(headers: Headers): string | null {
  const direct =
    headers.get("cf-connecting-ip") ||
    headers.get("x-vercel-forwarded-for") ||
    headers.get("x-real-ip") ||
    headers.get("x-forwarded-for");

  if (!direct) return null;
  const firstHop = direct.split(",")[0]?.trim();
  if (!firstHop || firstHop.length > 64) return null;
  return firstHop;
}
