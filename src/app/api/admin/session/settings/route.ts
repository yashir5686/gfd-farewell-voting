import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { sessionSettingsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = sessionSettingsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid session settings." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const session = await db.getCurrentSession();

    const nextMin = parsed.data.min_votes ?? session.min_votes;
    const nextMax = parsed.data.max_votes ?? session.max_votes;
    if (nextMax < nextMin) {
      return NextResponse.json(
        { error: "Maximum votes cannot be lower than minimum votes." },
        { status: 400 }
      );
    }

    const updated = await db.updateSession(session.id, parsed.data);

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "session.settings_update",
      entityType: "voting_session",
      entityId: session.id,
      previousValue: {
        title: session.title,
        duration_seconds: session.duration_seconds,
        min_votes: session.min_votes,
        max_votes: session.max_votes,
        show_vote_counts_public: session.show_vote_counts_public,
        strict_fingerprint_mode: session.strict_fingerprint_mode,
      },
      newValue: {
        title: updated.title,
        duration_seconds: updated.duration_seconds,
        min_votes: updated.min_votes,
        max_votes: updated.max_votes,
        show_vote_counts_public: updated.show_vote_counts_public,
        strict_fingerprint_mode: updated.strict_fingerprint_mode,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, session: updated });
  } catch (err) {
    console.error("[PATCH /api/admin/session/settings]", err);
    return NextResponse.json({ error: "Failed to update session settings." }, { status: 500 });
  }
}
