import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { escapeCsvCell } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const scope = request.nextUrl.searchParams.get("type") || "summary";
    const db = await getDb();
    const session = await db.getCurrentSession();

    let csvLines: string[] = [];
    let filename = `gfd-voting-${scope}.csv`;

    if (scope === "ballots") {
      const ballots = await db.getAllBallotsForExport(session.id);
      csvLines = [
        ["Receipt Code", "Vote Count", "Submitted At", "Risk Score", "Risk Flags", "Hashed IP Prefix"]
          .map(escapeCsvCell)
          .join(","),
        ...ballots.map((b) =>
          [
            b.receipt_code,
            b.vote_count,
            b.submitted_at,
            b.risk_score,
            b.risk_flags.join("; "),
            b.ip_hash_prefix ?? "",
          ]
            .map(escapeCsvCell)
            .join(",")
        ),
      ];
      filename = "gfd-ballots-anonymous.csv";
    } else if (scope === "attempts") {
      const attempts = await db.getVoteAttempts(session.id, 1000, false);
      csvLines = [
        ["Timestamp", "Attempt Type", "Severity", "Reason", "Metadata"]
          .map(escapeCsvCell)
          .join(","),
        ...attempts.map((a) =>
          [a.created_at, a.attempt_type, a.severity, a.reason, JSON.stringify(a.metadata)]
            .map(escapeCsvCell)
            .join(",")
        ),
      ];
      filename = "gfd-vote-attempts.csv";
    } else if (scope === "official") {
      const [actual, published] = await Promise.all([
        db.getActualVoteTotals(session.id),
        db.getPublishedResults(session.id),
      ]);
      const pubMap = new Map(published.map((p) => [p.contestant_id, p]));
      csvLines = [
        [
          "Contestant",
          "Subtitle",
          "Official Rank",
          "Award Label",
          "Excluded",
          "Visible Publicly",
          "Actual Votes (Read-Only)",
          "Natural Rank",
          "Override Reason",
        ]
          .map(escapeCsvCell)
          .join(","),
        ...actual.map((a) => {
          const pub = pubMap.get(a.contestant_id);
          return [
            a.contestant_name,
            a.contestant_subtitle ?? "",
            pub?.official_rank ?? "",
            pub?.award_label ?? "",
            pub?.is_excluded ? "Yes" : "No",
            pub?.is_visible_public === false ? "No" : "Yes",
            a.actual_votes,
            a.natural_rank,
            pub?.override_reason ?? "",
          ]
            .map(escapeCsvCell)
            .join(",");
        }),
      ];
      filename = "gfd-official-vs-actual-results.csv";
    } else {
      const totals = await db.getActualVoteTotals(session.id);
      csvLines = [
        ["Natural Rank", "Contestant", "Subtitle", "Active", "Actual Votes", "Vote Share %"]
          .map(escapeCsvCell)
          .join(","),
        ...totals.map((t) =>
          [
            t.natural_rank,
            t.contestant_name,
            t.contestant_subtitle ?? "",
            t.is_active ? "Yes" : "No",
            t.actual_votes,
            `${t.vote_percentage}%`,
          ]
            .map(escapeCsvCell)
            .join(",")
        ),
      ];
      filename = "gfd-actual-vote-totals.csv";
    }

    const csvContent = "\uFEFF" + csvLines.join("\r\n");
    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[GET /api/admin/export]", err);
    return NextResponse.json({ error: "Failed to export CSV." }, { status: 500 });
  }
}
