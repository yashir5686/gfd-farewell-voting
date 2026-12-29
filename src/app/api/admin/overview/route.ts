import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getBackendMode, getPublicSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const [serverNowIso, settings, session] = await Promise.all([
      db.getServerNow(),
      db.getEventSettings(),
      db.getCurrentSession(),
    ]);

    const [stats, actualTotals] = await Promise.all([
      db.getOverviewCounts(session.id),
      db.getActualVoteTotals(session.id),
    ]);

    const serverNowMs = new Date(serverNowIso).getTime();
    const endsAtMs = session.ends_at ? new Date(session.ends_at).getTime() : null;
    const remainingMs =
      session.status === "active" && endsAtMs !== null
        ? Math.max(0, endsAtMs - serverNowMs)
        : 0;

    const origin = new URL(request.url).origin;

    return NextResponse.json(
      {
        mode: getBackendMode(),
        admin: auth.admin,
        serverNow: serverNowIso,
        serverNowMs,
        publicUrl: getPublicSiteUrl(origin, settings.public_base_url),
        settings,
        session: {
          ...session,
          remainingMs,
        },
        stats,
        actualTotals,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/overview]", err);
    return NextResponse.json({ error: "Failed to load admin overview." }, { status: 500 });
  }
}
