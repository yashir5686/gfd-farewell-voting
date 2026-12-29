import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBackendMode, getIpRetentionHours } from "@/lib/env";
import { identifyVoterSchema } from "@/lib/validation";
import { attachVoterCookie, resolveVoterSignals } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (getBackendMode() === "unconfigured") {
    return NextResponse.json({ error: "Database backend is not configured." }, { status: 503 });
  }

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = identifyVoterSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid request payload." },
        { status: 400 }
      );
    }

    const db = await getDb();
    const signals = resolveVoterSignals(request, parsed.data);

    // Rate limit voter registration per IP softly (allow whole venue table on shared Wi-Fi)
    if (signals.ipHash) {
      const rl = await db.checkRateLimit(`identify:ip:${signals.ipHash}`, 120, 60);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: "Too many requests from this network. Please wait a moment." },
          { status: 429 }
        );
      }
    }

    const session = await db.getCurrentSession();
    const existing = await db.getExistingVoterBallot(
      session.id,
      signals.cookieTokenHash,
      signals.deviceTokenHash
    );

    await db.upsertVoterIdentifier({
      sessionId: session.id,
      cookieTokenHash: signals.cookieTokenHash,
      deviceTokenHash: signals.deviceTokenHash,
      browserFingerprintHash: signals.fingerprintHash,
      ipHash: signals.ipHash,
      userAgentHash: signals.userAgentHash,
      ipRetentionHours: getIpRetentionHours(),
    });

    const res = NextResponse.json(
      {
        ok: true,
        deviceToken: signals.deviceToken,
        hasVoted: existing.hasVoted,
        receiptCode: existing.receiptCode,
        submittedAt: existing.submittedAt,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
    if (signals.isNewCookie) {
      attachVoterCookie(res, signals.cookieToken, request);
    }
    return res;
  } catch (err) {
    console.error("[POST /api/voter/identify]", err);
    return NextResponse.json(
      { error: "Unable to initialize anonymous voter session." },
      { status: 500 }
    );
  }
}
