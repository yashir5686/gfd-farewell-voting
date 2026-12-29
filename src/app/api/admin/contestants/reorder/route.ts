import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { reorderContestantsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = reorderContestantsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid order payload." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const updated = await db.reorderContestants(parsed.data.orderedIds);

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "contestant.reorder",
      entityType: "contestant",
      newValue: { orderedIds: parsed.data.orderedIds },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, contestants: updated });
  } catch (err) {
    console.error("[POST /api/admin/contestants/reorder]", err);
    return NextResponse.json({ error: "Failed to reorder contestants." }, { status: 500 });
  }
}
