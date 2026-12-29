import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { removeStoredImage } from "@/lib/storage";
import {
  contestantUpdateSchema,
  isSafeAssetUrl,
  uuidSchema,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contestant ID." }, { status: 400 });
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = contestantUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    if (parsed.data.photo_url !== undefined && !isSafeAssetUrl(parsed.data.photo_url)) {
      return NextResponse.json({ error: "Invalid photo URL." }, { status: 400 });
    }

    const db = await getDb();
    const existing = await db.getContestantById(id);
    if (!existing) {
      return NextResponse.json({ error: "Contestant not found." }, { status: 404 });
    }

    const updated = await db.updateContestant(id, parsed.data);

    // Clean up replaced storage photo if changed
    if (
      parsed.data.photo_storage_path !== undefined &&
      existing.photo_storage_path &&
      existing.photo_storage_path !== parsed.data.photo_storage_path
    ) {
      await removeStoredImage(existing.photo_storage_path);
    }

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "contestant.update",
      entityType: "contestant",
      entityId: id,
      previousValue: {
        name: existing.name,
        subtitle: existing.subtitle,
        display_order: existing.display_order,
        is_active: existing.is_active,
        photo_url: existing.photo_url,
      },
      newValue: {
        name: updated.name,
        subtitle: updated.subtitle,
        display_order: updated.display_order,
        is_active: updated.is_active,
        photo_url: updated.photo_url,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, contestant: updated });
  } catch (err) {
    console.error("[PATCH /api/admin/contestants/[id]]", err);
    return NextResponse.json({ error: "Failed to update contestant." }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid contestant ID." }, { status: 400 });
  }

  try {
    const db = await getDb();
    const [existing, session, voteCount, resultsRefs] = await Promise.all([
      db.getContestantById(id),
      db.getCurrentSession(),
      db.countVotesForContestant(id),
      db.countResultsRefsForContestant(id),
    ]);

    if (!existing) {
      return NextResponse.json({ error: "Contestant not found." }, { status: 404 });
    }

    // Protect vote integrity: disallow deleting contestants once voting has started or votes exist
    if (session.has_ever_started || session.status === "active" || voteCount > 0 || resultsRefs > 0) {
      return NextResponse.json(
        {
          error:
            "Deleting contestants is disabled after voting has started to preserve vote record integrity. Please deactivate this contestant instead.",
          code: "DELETE_RESTRICTED",
          voteCount,
        },
        { status: 409 }
      );
    }

    await db.deleteContestant(id);
    if (existing.photo_storage_path) {
      await removeStoredImage(existing.photo_storage_path);
    }

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "contestant.delete",
      entityType: "contestant",
      entityId: id,
      previousValue: {
        name: existing.name,
        subtitle: existing.subtitle,
        display_order: existing.display_order,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[DELETE /api/admin/contestants/[id]]", err);
    return NextResponse.json(
      {
        error:
          "Cannot delete contestant because records reference them. Deactivate the contestant instead.",
      },
      { status: 409 }
    );
  }
}
