import { NextRequest, NextResponse } from "next/server";
import { getDb, BackendNotConfiguredError } from "@/lib/db";
import { getBackendMode, getIpRetentionHours, getSupabaseConfig } from "@/lib/env";
import { attachVoterCookie, resolveVoterSignals } from "@/lib/voter";
import type { PublicStateResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const mode = getBackendMode();

  if (mode === "unconfigured") {
    const emptyResponse: PublicStateResponse = {
      configured: false,
      mode: "unconfigured",
      serverNow: new Date().toISOString(),
      serverNowMs: Date.now(),
      settings: {
        brandName: "Ghori Fashion Designer",
        eventTitle: "Farewell Event & Fashion Show",
        welcomeMessage:
          "Welcome to an evening of couture, craft, and celebration. The voting backend is awaiting database configuration.",
        logoUrl: null,
        publicBaseUrl: null,
      },
      session: {
        id: "unconfigured",
        title: "Farewell Event & Fashion Show",
        status: "draft",
        durationSeconds: 300,
        startedAt: null,
        endsAt: null,
        stoppedAt: null,
        closedAt: null,
        remainingMs: 0,
        resultsStatus: "hidden",
        showVoteCountsPublic: false,
        minVotes: 2,
        maxVotes: 3,
      },
      contestants: [],
      voter: {
        hasVoted: false,
        receiptCode: null,
        submittedAt: null,
        deviceToken: "",
      },
      realtime: { enabled: false },
    };
    return NextResponse.json(emptyResponse, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const db = await getDb();
    const [serverNowIso, settings, session, contestants] = await Promise.all([
      db.getServerNow(),
      db.getEventSettings(),
      db.getCurrentSession(),
      db.listContestants(true),
    ]);

    const serverNowMs = new Date(serverNowIso).getTime();
    const endsAtMs = session.ends_at ? new Date(session.ends_at).getTime() : null;
    const remainingMs =
      session.status === "active" && endsAtMs !== null
        ? Math.max(0, endsAtMs - serverNowMs)
        : 0;

    const signals = resolveVoterSignals(request);

    // Rate limit excessive state polling? Generous limit so event crowds on shared Wi-Fi are never affected.
    const existingBallot = await db.getExistingVoterBallot(
      session.id,
      signals.cookieTokenHash,
      signals.deviceTokenHash
    );

    // Keep voter identifier updated once session exists (non-blocking if DB busy)
    await db.upsertVoterIdentifier({
      sessionId: session.id,
      cookieTokenHash: signals.cookieTokenHash,
      deviceTokenHash: signals.deviceTokenHash,
      browserFingerprintHash: signals.fingerprintHash,
      ipHash: signals.ipHash,
      userAgentHash: signals.userAgentHash,
      ipRetentionHours: getIpRetentionHours(),
    });

    const supabaseRealtime =
      mode === "supabase"
        ? (() => {
            const cfg = getSupabaseConfig();
            return {
              enabled: true,
              supabaseUrl: cfg.url,
              supabaseAnonKey: cfg.anonKey,
            };
          })()
        : { enabled: false };

    const payload: PublicStateResponse = {
      configured: true,
      mode,
      serverNow: serverNowIso,
      serverNowMs,
      settings: {
        brandName: settings.brand_name,
        eventTitle: settings.event_title,
        welcomeMessage: settings.welcome_message,
        logoUrl: settings.logo_url,
        publicBaseUrl: settings.public_base_url,
      },
      session: {
        id: session.id,
        title: session.title,
        status: session.status,
        durationSeconds: session.duration_seconds,
        startedAt: session.started_at,
        endsAt: session.ends_at,
        stoppedAt: session.stopped_at,
        closedAt: session.closed_at,
        remainingMs,
        resultsStatus: session.results_status,
        showVoteCountsPublic: session.show_vote_counts_public,
        minVotes: session.min_votes,
        maxVotes: session.max_votes,
      },
      contestants: contestants.map((c) => ({
        id: c.id,
        name: c.name,
        subtitle: c.subtitle,
        bio: c.bio,
        photo_url: c.photo_url,
        display_order: c.display_order,
      })),
      voter: {
        hasVoted: existingBallot.hasVoted,
        receiptCode: existingBallot.receiptCode,
        submittedAt: existingBallot.submittedAt,
        deviceToken: signals.deviceToken,
      },
      realtime: supabaseRealtime,
    };

    const res = NextResponse.json(payload, {
      status: 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
    if (signals.isNewCookie) {
      attachVoterCookie(res, signals.cookieToken, request);
    }
    return res;
  } catch (err) {
    if (err instanceof BackendNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error("[GET /api/state]", err);
    return NextResponse.json(
      { error: "Unable to load voting status right now." },
      { status: 500 }
    );
  }
}
