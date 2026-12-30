import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { contestantCreateSchema, isSafeAssetUrl } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const [session, contestants] = await Promise.all([
      db.getCurrentSession(),
      db.listContestants(false),
    ]);

    const actualTotals = await db.getActualVoteTotals(session.id);
    const voteMap = new Map(actualTotals.map((t) => [t.contestant_id, t.actual_votes]));

    return NextResponse.json(
      {
        contestants: contestants.map((c) => ({
          ...c,
          voteCount: voteMap.get(c.id) ?? 0,
        })),
        votingHasEverStarted: session.has_ever_started,
        votingStatus: session.status,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/contestants]", err);
    return NextResponse.json({ error: "Failed to fetch contestants." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = contestantCreateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid contestant details." },
        { status: 400 }
      );
    }

    if (!isSafeAssetUrl(parsed.data.photo_url)) {
      return NextResponse.json(
        { error: "Photo URL must start with https://, http://, or /." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const existing = await db.listContestants(false);
    const nextOrder =
      parsed.data.display_order !== undefined
        ? parsed.data.display_order
        : existing.length > 0
          ? Math.max(...existing.map((c) => c.display_order)) + 1
          : 1;

    const created = await db.createContestant({
      name: parsed.data.name,
      subtitle: parsed.data.subtitle || null,
      bio: parsed.data.bio || null,
      photo_url: parsed.data.photo_url || null,
      photo_storage_path: parsed.data.photo_storage_path || null,
      display_order: nextOrder,
      is_active: parsed.data.is_active ?? true,
      created_by: auth.admin.id,
    });

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "contestant.create",
      entityType: "contestant",
      entityId: created.id,
      newValue: {
        name: created.name,
        subtitle: created.subtitle,
        display_order: created.display_order,
        is_active: created.is_active,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, contestant: created }, { status: 201 });
  } catch (err) {
    console.error("[POST /api/admin/contestants]", err);
    return NextResponse.json({ error: "Failed to create contestant." }, { status: 500 });
  }
}
