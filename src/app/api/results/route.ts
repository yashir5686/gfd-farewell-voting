import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getBackendMode } from "@/lib/env";
import type { PublicResultItem } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  if (getBackendMode() === "unconfigured") {
    return NextResponse.json(
      {
        configured: false,
        status: "not_started",
        message: "Voting backend is not configured yet.",
        results: [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const db = await getDb();
    const [settings, session, serverNow] = await Promise.all([
      db.getEventSettings(),
      db.getCurrentSession(),
      db.getServerNow(),
    ]);

    // STRICT PRIVACY GATE: NEVER expose rankings or vote totals unless explicitly published by admin!
    if (session.results_status !== "published") {
      const message =
        session.status === "draft"
          ? "Voting has not started yet. Results will be announced after the show concludes."
          : session.status === "active"
            ? "Voting is currently live. Results will remain hidden until verified and approved by the event team."
            : "Voting has ended. Results will be announced shortly.";

      return NextResponse.json(
        {
          configured: true,
          serverNow,
          status: session.status === "draft" ? "not_started" : session.status === "active" ? "voting_active" : "pending",
          votingStatus: session.status,
          resultsStatus: session.results_status,
          message,
          showVoteCounts: false,
          settings: {
            brandName: settings.brand_name,
            eventTitle: settings.event_title,
            logoUrl: settings.logo_url,
          },
          results: [],
        },
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
    }

    const [publishedRows, contestants, actualTotals] = await Promise.all([
      db.getPublishedResults(session.id),
      db.listContestants(false),
      session.show_vote_counts_public ? db.getActualVoteTotals(session.id) : Promise.resolve([]),
    ]);

    const contestantMap = new Map(contestants.map((c) => [c.id, c]));
    const actualMap = new Map(actualTotals.map((a) => [a.contestant_id, a.actual_votes]));

    const items: PublicResultItem[] = publishedRows
      .filter((row) => !row.is_excluded && row.is_visible_public && row.official_rank !== null)
      .sort((a, b) => (a.official_rank ?? 9999) - (b.official_rank ?? 9999))
      .map((row) => {
        const contestant = contestantMap.get(row.contestant_id);
        const item: PublicResultItem = {
          contestant_id: row.contestant_id,
          name: contestant?.name || "Contestant",
          subtitle: contestant?.subtitle || null,
          photo_url: contestant?.photo_url || null,
          official_rank: row.official_rank!,
          award_label: row.award_label,
        };
        if (session.show_vote_counts_public) {
          item.votes = row.actual_votes_at_publish ?? actualMap.get(row.contestant_id) ?? 0;
        }
        return item;
      });

    return NextResponse.json(
      {
        configured: true,
        serverNow,
        status: "published",
        votingStatus: session.status,
        resultsStatus: session.results_status,
        publishedAt: session.published_at,
        message: "Official Results",
        showVoteCounts: session.show_vote_counts_public,
        settings: {
          brandName: settings.brand_name,
          eventTitle: settings.event_title,
          logoUrl: settings.logo_url,
        },
        results: items,
      },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    console.error("[GET /api/results]", err);
    return NextResponse.json({ error: "Unable to load results right now." }, { status: 500 });
  }
}
