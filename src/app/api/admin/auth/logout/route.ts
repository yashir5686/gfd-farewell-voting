import { NextRequest, NextResponse } from "next/server";
import {
  createSupabaseAuthServerClient,
  getAuthenticatedAdmin,
  LOCAL_ADMIN_COOKIE,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBackendMode, getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { isHttpsRequest } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const mode = getBackendMode();
  try {
    const admin = await getAuthenticatedAdmin();
    if (admin && mode !== "unconfigured") {
      const db = await getDb();
      const secrets = getSecuritySecrets();
      await db.appendAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        action: "admin.logout",
        entityType: "admin_user",
        entityId: admin.id,
        ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
      });
    }

    if (mode === "supabase") {
      const supabase = await createSupabaseAuthServerClient();
      await supabase.auth.signOut();
    }

    const res = NextResponse.json({ ok: true });
    res.cookies.set(LOCAL_ADMIN_COOKIE, "", {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  } catch (err) {
    console.error("[POST /api/admin/auth/logout]", err);
    return NextResponse.json({ ok: true });
  }
}
