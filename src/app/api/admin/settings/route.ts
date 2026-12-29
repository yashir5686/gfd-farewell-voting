import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getPublicSiteUrl, getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { eventSettingsUpdateSchema, isSafeAssetUrl } from "@/lib/validation";
import { removeStoredImage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const settings = await db.getEventSettings();
    const origin = new URL(request.url).origin;
    return NextResponse.json(
      {
        settings,
        resolvedPublicUrl: getPublicSiteUrl(origin, settings.public_base_url),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/settings]", err);
    return NextResponse.json({ error: "Failed to load event settings." }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = eventSettingsUpdateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid settings." },
        { status: 400 }
      );
    }

    if (parsed.data.logo_url !== undefined && !isSafeAssetUrl(parsed.data.logo_url)) {
      return NextResponse.json({ error: "Invalid logo URL." }, { status: 400 });
    }

    const db = await getDb();
    const prev = await db.getEventSettings();
    const updated = await db.updateEventSettings(parsed.data, auth.admin.id);

    if (
      parsed.data.logo_storage_path !== undefined &&
      prev.logo_storage_path &&
      prev.logo_storage_path !== parsed.data.logo_storage_path
    ) {
      await removeStoredImage(prev.logo_storage_path);
    }

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "settings.update",
      entityType: "event_settings",
      entityId: "1",
      previousValue: {
        brand_name: prev.brand_name,
        event_title: prev.event_title,
        logo_url: prev.logo_url,
        public_base_url: prev.public_base_url,
      },
      newValue: {
        brand_name: updated.brand_name,
        event_title: updated.event_title,
        logo_url: updated.logo_url,
        public_base_url: updated.public_base_url,
      },
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    const origin = new URL(request.url).origin;
    return NextResponse.json({
      ok: true,
      settings: updated,
      resolvedPublicUrl: getPublicSiteUrl(origin, updated.public_base_url),
    });
  } catch (err) {
    console.error("[PATCH /api/admin/settings]", err);
    return NextResponse.json({ error: "Failed to save settings." }, { status: 500 });
  }
}
