import { NextRequest, NextResponse } from "next/server";
import {
  createSupabaseAuthServerClient,
  LOCAL_ADMIN_COOKIE,
  signInLocalDevAdmin,
} from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBackendMode, getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { loginSchema } from "@/lib/validation";
import { isHttpsRequest } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const mode = getBackendMode();
  if (mode === "unconfigured") {
    return NextResponse.json(
      { error: "Database backend is not configured yet. See SETUP.md." },
      { status: 503 }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = loginSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const secrets = getSecuritySecrets();
    const ipHash = hashIpAddress(secrets.ipHash, extractClientIp(request.headers));

    // Brute-force protection: max 15 login attempts per 5 minutes per IP
    if (ipHash) {
      const rl = await db.checkRateLimit(`admin_login:ip:${ipHash}`, 15, 300);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Too many sign-in attempts. Please wait 5 minutes and try again." },
          { status: 429 }
        );
      }
    }

    if (mode === "supabase") {
      const supabase = await createSupabaseAuthServerClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error || !data.user) {
        return NextResponse.json({ error: "Invalid email or password." }, { status: 401 });
      }

      const admin = await db.getAdminById(data.user.id);
      if (!admin || !admin.is_active) {
        await supabase.auth.signOut();
        return NextResponse.json(
          { error: "This account is not authorized as an event administrator." },
          { status: 403 }
        );
      }

      await db.appendAuditLog({
        adminId: admin.id,
        adminEmail: admin.email,
        action: "admin.login",
        entityType: "admin_user",
        entityId: admin.id,
        ipHash,
      });

      return NextResponse.json({ ok: true, admin });
    }

    // Local PostgreSQL dev/test mode
    const result = await signInLocalDevAdmin(parsed.data.email, parsed.data.password);
    if (!result.ok || !result.admin || !result.cookieValue) {
      return NextResponse.json(
        { error: result.error || "Invalid email or password." },
        { status: 401 }
      );
    }

    await db.appendAuditLog({
      adminId: result.admin.id,
      adminEmail: result.admin.email,
      action: "admin.login",
      entityType: "admin_user",
      entityId: result.admin.id,
      reason: "Signed in via local PostgreSQL dev mode.",
      ipHash,
    });

    const res = NextResponse.json({ ok: true, admin: result.admin });
    res.cookies.set(LOCAL_ADMIN_COOKIE, result.cookieValue, {
      httpOnly: true,
      secure: isHttpsRequest(request),
      sameSite: "lax",
      path: "/",
      maxAge: result.maxAge || 43200,
    });
    return res;
  } catch (err) {
    console.error("[POST /api/admin/auth/login]", err);
    return NextResponse.json({ error: "Unable to sign in right now." }, { status: 500 });
  }
}
