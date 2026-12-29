import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const suspiciousOnly = request.nextUrl.searchParams.get("suspicious") === "1";
    const db = await getDb();
    const session = await db.getCurrentSession();

    const [recentBallots, attempts, overview] = await Promise.all([
      db.getRecentBallots(session.id, 60),
      db.getVoteAttempts(session.id, 120, suspiciousOnly),
      db.getOverviewCounts(session.id),
    ]);

    return NextResponse.json(
      { recentBallots, attempts, overview },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/activity]", err);
    return NextResponse.json({ error: "Failed to load voting activity." }, { status: 500 });
  }
}
