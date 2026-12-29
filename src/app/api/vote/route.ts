import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBackendMode, getIpRetentionHours } from "@/lib/env";
import { generateReceiptCode } from "@/lib/crypto";
import { voteSubmissionSchema } from "@/lib/validation";
import { attachVoterCookie, resolveVoterSignals } from "@/lib/voter";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (getBackendMode() === "unconfigured") {
    return NextResponse.json(
      { ok: false, code: "UNCONFIGURED", message: "Voting backend is not configured." },
      { status: 503 }
    );
  }

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = voteSubmissionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_PAYLOAD",
          message: parsed.error.issues[0]?.message || "Invalid ballot submission.",
        },
        { status: 400 }
      );
    }

    const db = await getDb();
    const signals = resolveVoterSignals(request, {
      deviceToken: parsed.data.deviceToken,
      fingerprint: parsed.data.fingerprint,
    });
    const session = await db.getCurrentSession();

    // Multi-tier rate limiting (venue Wi-Fi safe!)
    // 1. Per cookie/device: max 6 vote attempts per 60s
    const cookieRl = await db.checkRateLimit(`vote:cookie:${signals.cookieTokenHash}`, 6, 60);
    if (!cookieRl.allowed) {
      await db.logVoteAttempt({
        sessionId: session.id,
        cookieTokenHash: signals.cookieTokenHash,
        deviceTokenHash: signals.deviceTokenHash,
        browserFingerprintHash: signals.fingerprintHash,
        ipHash: signals.ipHash,
        attemptType: "rate_limited",
        severity: "warning",
        reason: "Exceeded per-browser vote submission rate limit (6/min).",
      });
      return NextResponse.json(
        {
          ok: false,
          code: "RATE_LIMITED",
          message: "Too many submission attempts. Please wait a moment.",
        },
        { status: 429 }
      );
    }

    // 2. Per hashed IP: generous 45 submissions per 60s so shared venue Wi-Fi attendees aren't blocked
    if (signals.ipHash) {
      const ipRl = await db.checkRateLimit(`vote:ip:${signals.ipHash}`, 45, 60);
      if (!ipRl.allowed) {
        await db.logVoteAttempt({
          sessionId: session.id,
          cookieTokenHash: signals.cookieTokenHash,
          deviceTokenHash: signals.deviceTokenHash,
          browserFingerprintHash: signals.fingerprintHash,
          ipHash: signals.ipHash,
          attemptType: "rate_limited",
          severity: "high",
          reason: "Exceeded shared-network IP rate limit (45/min).",
        });
        return NextResponse.json(
          {
            ok: false,
            code: "RATE_LIMITED",
            message: "Network submission limit reached. Please retry in a few seconds.",
          },
          { status: 429 }
        );
      }
    }

    // Double-check unique contestant IDs server-side (also enforced inside PostgreSQL RPC + UNIQUE constraint)
    const uniqueIds = new Set(parsed.data.contestantIds);
    if (uniqueIds.size !== parsed.data.contestantIds.length) {
      return NextResponse.json(
        {
          ok: false,
          code: "DUPLICATE_CONTESTANT",
          message: "You can vote for each contestant only once.",
        },
        { status: 400 }
      );
    }

    const receiptCode = generateReceiptCode();
    const result = await db.castBallotAtomic({
      sessionId: session.id,
      cookieTokenHash: signals.cookieTokenHash,
      deviceTokenHash: signals.deviceTokenHash,
      browserFingerprintHash: signals.fingerprintHash,
      ipHash: signals.ipHash,
      userAgentHash: signals.userAgentHash,
      contestantIds: parsed.data.contestantIds,
      receiptCode,
      ipRetentionHours: getIpRetentionHours(),
    });

    let statusCode = 200;
    if (!result.ok) {
      if (result.code === "ALREADY_VOTED") statusCode = 409;
      else if (result.code === "VOTING_EXPIRED" || result.code === "VOTING_NOT_ACTIVE") statusCode = 403;
      else if (result.code === "POSSIBLE_DUPLICATE_BLOCKED") statusCode = 409;
      else statusCode = 400;
    }

    const res = NextResponse.json(
      {
        ...result,
        deviceToken: signals.deviceToken,
      },
      { status: statusCode, headers: { "Cache-Control": "no-store" } }
    );
    attachVoterCookie(res, signals.cookieToken, request);
    return res;
  } catch (err) {
    console.error("[POST /api/vote]", err);
    return NextResponse.json(
      { ok: false, code: "SERVER_ERROR", message: "Could not record your vote. Please try again." },
      { status: 500 }
    );
  }
}
