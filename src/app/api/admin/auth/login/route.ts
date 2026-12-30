import { NextRequest, NextResponse } from "next/server";
import { ADMIN_SESSION_COOKIE, ADMIN_SESSION_MAX_AGE_MS } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBackendMode, getSecuritySecrets } from "@/lib/env";
import { getFirebaseAdminAuth } from "@/lib/firebase/admin";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { loginSchema } from "@/lib/validation";
import { isHttpsRequest } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (getBackendMode() !== "firebase") {
    return NextResponse.json(
      { error: "Firebase backend is not configured yet. See SETUP.md." },
      { status: 503 }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid authentication request." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const secrets = getSecuritySecrets();
    const ipHash = hashIpAddress(secrets.ipHash, extractClientIp(request.headers));

    // Brute-force protection: max 15 login exchanges per 5 minutes per IP
    if (ipHash) {
      const rl = await db.checkRateLimit(`admin_login:ip:${ipHash}`, 15, 300);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Too many sign-in attempts. Please wait 5 minutes and try again." },
          { status: 429 }
        );
      }
    }

    const auth = getFirebaseAdminAuth();
    let decodedUid: string;
    try {
      const decoded = await auth.verifyIdToken(parsed.data.idToken, true);
      decodedUid = decoded.uid;
    } catch {
      return NextResponse.json(
        { error: "Invalid or expired Firebase sign-in token." },
        { status: 401 }
      );
    }

    // Strict allowlist: only active records in Firestore admin_users/{uid} may enter /admin
    const admin = await db.getAdminById(decodedUid);
    if (!admin || !admin.is_active) {
      return NextResponse.json(
        { error: "This Firebase account is not authorized as an event administrator." },
        { status: 403 }
      );
    }

    const sessionCookie = await auth.createSessionCookie(parsed.data.idToken, {
      expiresIn: ADMIN_SESSION_MAX_AGE_MS,
    });

    await db.appendAuditLog({
      adminId: admin.id,
      adminEmail: admin.email,
      action: "admin.login",
      entityType: "admin_user",
      entityId: admin.id,
      ipHash,
    });

    const res = NextResponse.json({ ok: true, admin });
    res.cookies.set(ADMIN_SESSION_COOKIE, sessionCookie, {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: "lax",
      path: "/",
      maxAge: Math.floor(ADMIN_SESSION_MAX_AGE_MS / 1000),
    });
    return res;
  } catch (err) {
    console.error("[POST /api/admin/auth/login]", err);
    return NextResponse.json({ error: "Unable to sign in right now." }, { status: 500 });
  }
}
