import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBackendMode } from "@/lib/env";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin";
import type { AdminUser } from "@/lib/types";

export const ADMIN_SESSION_COOKIE = "gfd_admin_session";
export const ADMIN_SESSION_MAX_AGE_MS = 1000 * 60 * 60 * 12; // 12 hours

export async function getAuthenticatedAdmin(): Promise<AdminUser | null> {
  if (getBackendMode() !== "firebase") return null;

  const cookieStore = await cookies();
  const sessionCookie = cookieStore.get(ADMIN_SESSION_COOKIE)?.value;
  if (!sessionCookie) return null;

  try {
    const auth = getFirebaseAdminAuth();
    // checkRevoked = true ensures revoked sessions lose access immediately
    const decoded = await auth.verifySessionCookie(sessionCookie, true);
    const db = await getDb();
    const admin = await db.getAdminById(decoded.uid);
    if (!admin || !admin.is_active) return null;
    return admin;
  } catch {
    return null;
  }
}

export async function requireAdminApi(): Promise<
  { ok: true; admin: AdminUser } | { ok: false; response: NextResponse }
> {
  if (getBackendMode() !== "firebase") {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Firebase backend is not configured yet. See SETUP.md." },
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
