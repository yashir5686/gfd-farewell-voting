import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const db = await getDb();
    const session = await db.getCurrentSession();
    const [actualResults, publishedRows, contestants] = await Promise.all([
      db.getActualVoteTotals(session.id),
      db.getPublishedResults(session.id),
      db.listContestants(false),
    ]);

    const publishedMap = new Map(publishedRows.map((p) => [p.contestant_id, p]));
    const defaultAwards = new Map<number, string>([
      [1, "Winner"],
      [2, "First Runner-Up"],
      [3, "Second Runner-Up"],
    ]);

    // Build editable official roster merging existing overrides or defaulting to natural order
    const officialDraft = [...actualResults]
      .sort((a, b) => {
        const pa = publishedMap.get(a.contestant_id);
        const pb = publishedMap.get(b.contestant_id);
        if (publishedRows.length > 0) {
          const ra = pa?.is_excluded ? 9999 : (pa?.official_rank ?? 9000 + a.natural_rank);
          const rb = pb?.is_excluded ? 9999 : (pb?.official_rank ?? 9000 + b.natural_rank);
          return ra - rb;
        }
        return a.natural_rank - b.natural_rank;
      })
      .map((a, idx) => {
        const pub = publishedMap.get(a.contestant_id);
        const rank = pub ? pub.official_rank : idx + 1;
        return {
          contestant_id: a.contestant_id,
          name: a.contestant_name,
          subtitle: a.contestant_subtitle,
          photo_url: a.photo_url,
          is_active: a.is_active,
          actual_votes: a.actual_votes,
          natural_rank: a.natural_rank,
          official_rank: rank,
          award_label: pub ? pub.award_label : rank ? (defaultAwards.get(rank) ?? null) : null,
          is_excluded: pub?.is_excluded ?? false,
          is_visible_public: pub ? pub.is_visible_public : true,
          override_reason: pub?.override_reason ?? null,
        };
      });

    return NextResponse.json(
      {
        session,
        actualResults,
        officialResults: officialDraft,
        hasSavedOfficialOverrides: publishedRows.length > 0,
        contestantCount: contestants.length,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[GET /api/admin/results]", err);
    return NextResponse.json({ error: "Failed to load results." }, { status: 500 });
  }
}
