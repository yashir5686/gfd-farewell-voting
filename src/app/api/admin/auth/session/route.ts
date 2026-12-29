import { NextResponse } from "next/server";
import { getAuthenticatedAdmin } from "@/lib/auth";
import { getBackendMode } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const mode = getBackendMode();
  if (mode === "unconfigured") {
    return NextResponse.json(
      { authenticated: false, mode, admin: null },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const admin = await getAuthenticatedAdmin();
    if (!admin) {
      return NextResponse.json(
        { authenticated: false, mode, admin: null },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }
    return NextResponse.json(
      { authenticated: true, mode, admin },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      { authenticated: false, mode, admin: null },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }
}
