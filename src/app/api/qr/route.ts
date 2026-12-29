import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { getDb } from "@/lib/db";
import { getBackendMode, getPublicSiteUrl } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const format = request.nextUrl.searchParams.get("format") || "png";
    const download = request.nextUrl.searchParams.get("download") === "1";
    const urlOverride = request.nextUrl.searchParams.get("url");

    let dbOverride: string | null = null;
    if (getBackendMode() !== "unconfigured") {
      try {
        const db = await getDb();
        const settings = await db.getEventSettings();
        dbOverride = settings.public_base_url;
      } catch {
        // Fallback to env/origin
      }
    }

    const origin = request.nextUrl.origin;
    const targetBase = getPublicSiteUrl(origin, urlOverride || dbOverride);
    const targetUrl = targetBase;

    if (format === "svg") {
      const svg = await QRCode.toString(targetUrl, {
        type: "svg",
        margin: 2,
        errorCorrectionLevel: "H",
        color: {
          dark: "#0B0B0D",
          light: "#FFFFFF",
        },
      });
      return new NextResponse(svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "no-store",
          ...(download
            ? { "Content-Disposition": 'attachment; filename="gfd-voting-qr.svg"' }
            : {}),
        },
      });
    }

    // High-resolution print-ready PNG (2048px wide for event posters)
    const sizeParam = Number.parseInt(request.nextUrl.searchParams.get("size") || "1200", 10);
    const width = Number.isNaN(sizeParam) ? 1200 : Math.min(2400, Math.max(256, sizeParam));

    const pngBuffer = await QRCode.toBuffer(targetUrl, {
      type: "png",
      width,
      margin: 3,
      errorCorrectionLevel: "H",
      color: {
        dark: "#0B0B0D",
        light: "#FFFFFF",
      },
    });

    return new NextResponse(new Uint8Array(pngBuffer), {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "no-store",
        ...(download
          ? { "Content-Disposition": 'attachment; filename="gfd-voting-qr-poster.png"' }
          : {}),
      },
    });
  } catch (err) {
    console.error("[GET /api/qr]", err);
    return NextResponse.json({ error: "Could not generate QR code." }, { status: 500 });
  }
}
