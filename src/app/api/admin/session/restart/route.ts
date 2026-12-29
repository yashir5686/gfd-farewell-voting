import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { sessionRestartSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = sessionRestartSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid restart parameters." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const [session, activeContestants, serverNowIso] = await Promise.all([
      db.getCurrentSession(),
      db.listContestants(true),
      db.getServerNow(),
    ]);

    if (activeContestants.length < session.min_votes) {
      return NextResponse.json(
        { error: `Activate at least ${session.min_votes} contestants before restarting voting.` },
        { status: 400 }
      );
    }

    const duration = parsed.data.durationSeconds ?? session.duration_seconds;
    const nowMs = new Date(serverNowIso).getTime();
    const endsAtIso = new Date(nowMs + duration * 1000).toISOString();

    const updated = await db.updateSession(session.id, {
      duration_seconds: duration,
      status: "active",
      started_at: serverNowIso,
      ends_at: endsAtIso,
      stopped_at: null,
      closed_at: null,
      results_status: "hidden",
      has_ever_started: true,
    });

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "session.restart",
      entityType: "voting_session",
      entityId: session.id,
      previousValue: {
        status: session.status,
        started_at: session.started_at,
        ends_at: session.ends_at,
        results_status: session.results_status,
      },
      newValue: {
        status: updated.status,
        duration_seconds: updated.duration_seconds,
        started_at: updated.started_at,
        ends_at: updated.ends_at,
        results_status: updated.results_status,
      },
      reason: parsed.data.reason || "Admin restarted voting countdown (existing ballots preserved).",
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, session: updated, serverNow: serverNowIso });
  } catch (err) {
    console.error("[POST /api/admin/session/restart]", err);
    return NextResponse.json({ error: "Failed to restart voting session." }, { status: 500 });
  }
}
