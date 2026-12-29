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
    const result = await db.purgeExpiredIpHashes();
    const secrets = getSecuritySecrets();

    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "privacy.purge_expired_ips",
      entityType: "security",
      newValue: result,
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, result });
  } catch (err) {
    console.error("[POST /api/admin/privacy/purge-ips]", err);
    return NextResponse.json({ error: "Failed to purge expired IP hashes." }, { status: 500 });
  }
}
