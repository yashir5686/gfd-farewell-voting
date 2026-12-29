import crypto from "crypto";

export type BackendMode = "supabase" | "local_pg" | "unconfigured";

let cachedDevSecrets: {
  voterCookie: string;
  ipHash: string;
  deviceToken: string;
  localSession: string;
} | null = null;

function getProcessLocalDevSecrets() {
  if (!cachedDevSecrets) {
    // Deterministic per local data dir or random ephemeral for non-production testing
    const seed = process.cwd() + "|gfd-local-dev-only";
    const derive = (label: string) =>
      crypto.createHash("sha256").update(`${seed}|${label}`).digest("hex");
    cachedDevSecrets = {
      voterCookie: derive("voter-cookie"),
      ipHash: derive("ip-hash"),
      deviceToken: derive("device-token"),
      localSession: derive("local-session"),
    };
  }
  return cachedDevSecrets;
}

export function getBackendMode(): BackendMode {
  const hasSupabaseUrl = Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL?.trim());
  const hasSupabaseAnon = Boolean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim());
  const hasSupabaseService = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim());

  if (hasSupabaseUrl && hasSupabaseAnon && hasSupabaseService) {
    return "supabase";
  }

  // Never permit local embedded PGlite on serverless Vercel deployments
  if (process.env.ENABLE_LOCAL_PG === "true" && !process.env.VERCEL) {
    return "local_pg";
  }

  return "unconfigured";
}

export function getSupabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !anonKey || !serviceRoleKey) {
    throw new Error(
      "Supabase environment variables are missing. Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  return {
    url,
    anonKey,
    serviceRoleKey,
    contestantBucket: process.env.SUPABASE_CONTESTANT_BUCKET?.trim() || "contestant-photos",
    brandBucket: process.env.SUPABASE_BRAND_BUCKET?.trim() || "brand-assets",
  };
}

export function getSecuritySecrets() {
  const mode = getBackendMode();
  const isStrictProd = mode === "supabase" && process.env.NODE_ENV === "production";

  const voterCookie = process.env.VOTER_COOKIE_SECRET?.trim();
  const ipHash = process.env.IP_HASH_SECRET?.trim();
  const deviceToken = process.env.DEVICE_TOKEN_SECRET?.trim();
  const localSession = process.env.LOCAL_SESSION_SECRET?.trim();

  if (isStrictProd && (!voterCookie || !ipHash || !deviceToken)) {
    throw new Error(
      "Missing required production security secrets: VOTER_COOKIE_SECRET, IP_HASH_SECRET, and DEVICE_TOKEN_SECRET."
    );
  }

  const fallback = getProcessLocalDevSecrets();
  return {
    voterCookie: voterCookie || fallback.voterCookie,
    ipHash: ipHash || fallback.ipHash,
    deviceToken: deviceToken || fallback.deviceToken,
    localSession: localSession || fallback.localSession,
  };
}

export function getIpRetentionHours(): number {
  const parsed = Number.parseInt(process.env.IP_RETENTION_HOURS || "48", 10);
  if (Number.isNaN(parsed) || parsed < 1 || parsed > 720) return 48;
  return parsed;
}

export function getPublicSiteUrl(fallbackOrigin?: string, dbOverride?: string | null): string {
  const candidate =
    dbOverride?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    fallbackOrigin?.trim() ||
    "http://localhost:3000";

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return "http://localhost:3000";
    }
    return parsed.origin + (parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, ""));
  } catch {
    return "http://localhost:3000";
  }
}

export function getLocalAdminConfig() {
  return {
    email: (process.env.LOCAL_ADMIN_EMAIL?.trim() || "admin@ghorifashion.local").toLowerCase(),
    password: process.env.LOCAL_ADMIN_PASSWORD || "",
    fullName: process.env.LOCAL_ADMIN_NAME?.trim() || "GFD Event Administrator",
  };
}
