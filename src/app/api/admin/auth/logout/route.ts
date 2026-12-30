import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, getAuthenticatedAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBackendMode, getSecuritySecrets } from "@/lib/env";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { isHttpsRequest } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const admin = await getAuthenticatedAdmin();
    if (admin && getBackendMode() === "firebase") {
      const db = await getDb();
      const secrets = getSecuritySecrets();
      await Promise.all([
        db.appendAuditLog({
          adminId: admin.id,
          adminEmail: admin.email,
          action: "admin.logout",
          entityType: "admin_user",
          entityId: admin.id,
          ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
        }),
        getFirebaseAdminAuth().revokeRefreshTokens(admin.id).catch(() => undefined),
      ]);
    }
  } catch (err) {
    console.error("[POST /api/admin/auth/logout]", err);
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_SESSION_COOKIE, "", {
    httpOnly: true,
    secure: isHttpsRequest(request),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
