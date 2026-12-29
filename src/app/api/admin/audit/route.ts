import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const logs = await db.listAuditLogs(200);
    return NextResponse.json({ logs }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[GET /api/admin/audit]", err);
    return NextResponse.json({ error: "Failed to load audit logs." }, { status: 500 });
  }
}
