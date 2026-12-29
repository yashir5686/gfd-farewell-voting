import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { sessionStartSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = sessionStartSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid start parameters." },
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
        {
          error: `Add and activate at least ${session.min_votes} contestants before starting voting.`,
        },
        { status: 400 }
      );
    }

    if (session.status === "active") {
      return NextResponse.json(
        { error: "Voting is already active." },
        { status: 409 }
      );
    }

    const duration = parsed.data.durationSeconds ?? session.duration_seconds;
    const nowMs = new Date(serverNowIso).getTime();
    const endsAtIso = new Date(nowMs + duration * 1000).toISOString();

    const updated = await db.updateSession(session.id, {
      title: parsed.data.title ?? session.title,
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
      action: "session.start",
      entityType: "voting_session",
      entityId: session.id,
      previousValue: { status: session.status, duration_seconds: session.duration_seconds },
      newValue: {
        status: updated.status,
        duration_seconds: updated.duration_seconds,
        started_at: updated.started_at,
        ends_at: updated.ends_at,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, session: updated, serverNow: serverNowIso });
  } catch (err) {
    console.error("[POST /api/admin/session/start]", err);
    return NextResponse.json({ error: "Failed to start voting session." }, { status: 500 });
  }
}
