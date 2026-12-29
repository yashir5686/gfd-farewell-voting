import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import {
  getBackendMode,
  getLocalAdminConfig,
  getSecuritySecrets,
  getSupabaseConfig,
} from "@/lib/env";
import { signJsonPayload, timingSafeEqualStr, verifyJsonPayload } from "@/lib/crypto";
import type { AdminUser } from "@/lib/types";
import crypto from "crypto";

export const LOCAL_ADMIN_COOKIE = "gfd_local_admin";

interface LocalAdminSessionPayload {
  id: string;
  email: string;
  exp: number;
  [key: string]: unknown;
}

export async function createSupabaseAuthServerClient() {
  const cfg = getSupabaseConfig();
  const cookieStore = await cookies();
  return createServerClient(cfg.url, cfg.anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server component render context cannot mutate cookies directly
        }
      },
    },
  });
}

export async function getAuthenticatedAdmin(): Promise<AdminUser | null> {
  const mode = getBackendMode();
  if (mode === "unconfigured") return null;

  const db = await getDb();

  if (mode === "supabase") {
    const supabase = await createSupabaseAuthServerClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) return null;

    const admin = await db.getAdminById(user.id);
    if (!admin || !admin.is_active) return null;
    return admin;
  }

  // Local PostgreSQL (PGlite) dev/test mode admin session verification
  const cookieStore = await cookies();
  const token = cookieStore.get(LOCAL_ADMIN_COOKIE)?.value;
  const secrets = getSecuritySecrets();
  const payload = verifyJsonPayload<LocalAdminSessionPayload>(secrets.localSession, token);
  if (!payload || !payload.id || typeof payload.exp !== "number") return null;
  if (Date.now() > payload.exp) return null;

  const admin = await db.getAdminById(payload.id);
  if (!admin || !admin.is_active) return null;
  return admin;
}

export async function requireAdminApi(): Promise<
  { ok: true; admin: AdminUser } | { ok: false; response: NextResponse }
> {
  const mode = getBackendMode();
  if (mode === "unconfigured") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Database backend is not configured yet. See SETUP.md." },
        { status: 503 }
      ),
    };
  }

  const admin = await getAuthenticatedAdmin();
  if (!admin) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Unauthorized. Administrator sign-in is required." },
        { status: 401 }
      ),
    };
  }

  return { ok: true, admin };
}

export async function signInLocalDevAdmin(email: string, password: string): Promise<{
  ok: boolean;
  admin?: AdminUser;
  cookieValue?: string;
  maxAge?: number;
  error?: string;
}> {
  const localCfg = getLocalAdminConfig();
  if (!localCfg.password) {
    return {
      ok: false,
      error: "LOCAL_ADMIN_PASSWORD is not set in environment.",
    };
  }

  const emailMatches = email.trim().toLowerCase() === localCfg.email;
  const passwordMatches = timingSafeEqualStr(password, localCfg.password);

  if (!emailMatches || !passwordMatches) {
    return { ok: false, error: "Invalid email or password." };
  }

  const db = await getDb();
  const deterministicId = crypto
    .createHash("sha256")
    .update(`gfd-local-admin:${localCfg.email}`)
    .digest("hex");
  const uuidLike = `${deterministicId.slice(0, 8)}-${deterministicId.slice(8, 12)}-4${deterministicId.slice(13, 16)}-a${deterministicId.slice(17, 20)}-${deterministicId.slice(20, 32)}`;

  const admin = await db.upsertLocalAdmin!(uuidLike, localCfg.email, localCfg.fullName);
  const secrets = getSecuritySecrets();
  const maxAge = 60 * 60 * 12; // 12 hours
  const cookieValue = signJsonPayload(secrets.localSession, {
    id: admin.id,
    email: admin.email,
    exp: Date.now() + maxAge * 1000,
  });

  return { ok: true, admin, cookieValue, maxAge };
}
