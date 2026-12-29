import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { sessionResetSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = sessionResetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Type RESET to confirm." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const session = await db.getCurrentSession();
    const secrets = getSecuritySecrets();
    const ipHash = hashIpAddress(secrets.ipHash, extractClientIp(request.headers));

    const result = await db.resetVotingSession(
      session.id,
      auth.admin.id,
      auth.admin.email,
      parsed.data.reason || "Administrator reset voting session.",
      ipHash
    );

    if (!result.ok) {
      return NextResponse.json({ error: result.message || "Reset failed." }, { status: 400 });
    }

    const refreshed = await db.getCurrentSession();
    return NextResponse.json({ ok: true, session: refreshed, summary: result });
  } catch (err) {
    console.error("[POST /api/admin/session/reset]", err);
    return NextResponse.json({ error: "Failed to reset voting session." }, { status: 500 });
  }
}
