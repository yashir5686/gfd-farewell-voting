import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBackendMode } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const mode = getBackendMode();
  if (mode === "unconfigured") {
    return NextResponse.json(
      { ok: false, mode, dbConnected: false },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const db = await getDb();
    const serverNow = await db.getServerNow();
    return NextResponse.json(
      { ok: true, mode, dbConnected: true, serverNow },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, mode, dbConnected: false },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
