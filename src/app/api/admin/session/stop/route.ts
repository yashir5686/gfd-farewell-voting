import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const [session, serverNowIso] = await Promise.all([
      db.getCurrentSession(),
      db.getServerNow(),
    ]);

    if (session.status !== "active") {
      return NextResponse.json(
        { error: "Voting is not currently active." },
        { status: 409 }
      );
    }

    const updated = await db.updateSession(session.id, {
      status: "stopped",
      stopped_at: serverNowIso,
      closed_at: serverNowIso,
      results_status: session.results_status === "published" ? "unpublished" : session.results_status,
    });

    await db.refreshActualVoteSnapshot(session.id);

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "session.stop",
      entityType: "voting_session",
      entityId: session.id,
      previousValue: { status: session.status, ends_at: session.ends_at },
      newValue: { status: updated.status, stopped_at: updated.stopped_at },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, session: updated, serverNow: serverNowIso });
  } catch (err) {
    console.error("[POST /api/admin/session/stop]", err);
    return NextResponse.json({ error: "Failed to stop voting session." }, { status: 500 });
  }
}
