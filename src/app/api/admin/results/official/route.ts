import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";
import { updateOfficialResultsSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function PUT(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = updateOfficialResultsSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid official results payload." },
        { status: 400 }
      );
    }

    // Check duplicate ranks among non-excluded contestants
    const seenRanks = new Set<number>();
    for (const row of parsed.data.results) {
      if (!row.is_excluded && row.official_rank !== null) {
        if (seenRanks.has(row.official_rank)) {
          return NextResponse.json(
            {
              error: `Duplicate official rank #${row.official_rank}. Each included contestant must have a unique rank.`,
            },
            { status: 400 }
          );
        }
        seenRanks.add(row.official_rank);
      }
    }

    const db = await getDb();
    const session = await db.getCurrentSession();
    const [actualTotals, previousOfficial] = await Promise.all([
      db.getActualVoteTotals(session.id),
      db.getPublishedResults(session.id),
    ]);
    const actualMap = new Map(actualTotals.map((a) => [a.contestant_id, a.actual_votes]));
    const validIds = new Set(actualTotals.map((a) => a.contestant_id));

    for (const row of parsed.data.results) {
      if (!validIds.has(row.contestant_id)) {
        return NextResponse.json(
          { error: "One or more contestants in the official ranking do not exist." },
          { status: 400 }
        );
      }
    }

    const saved = await db.replacePublishedResults(
      session.id,
      parsed.data.results.map((r) => ({
        contestant_id: r.contestant_id,
        official_rank: r.is_excluded ? null : r.official_rank,
        award_label: r.award_label?.trim() || null,
        is_excluded: r.is_excluded,
        is_visible_public: r.is_excluded ? false : r.is_visible_public,
        override_reason: r.override_reason?.trim() || parsed.data.reason || null,
        actual_votes_at_publish: actualMap.get(r.contestant_id) ?? 0,
      })),
      auth.admin.id
    );

    let updatedSession = session;
    if (parsed.data.show_vote_counts_public !== undefined) {
      updatedSession = await db.updateSession(session.id, {
        show_vote_counts_public: parsed.data.show_vote_counts_public,
      });
    }

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: "results.official_override_save",
      entityType: "published_results",
      entityId: session.id,
      previousValue: {
        show_vote_counts_public: session.show_vote_counts_public,
        rows: previousOfficial.map((p) => ({
          contestant_id: p.contestant_id,
          official_rank: p.official_rank,
          award_label: p.award_label,
          is_excluded: p.is_excluded,
          is_visible_public: p.is_visible_public,
        })),
      },
      newValue: {
        show_vote_counts_public: updatedSession.show_vote_counts_public,
        rows: saved.map((p) => ({
          contestant_id: p.contestant_id,
          official_rank: p.official_rank,
          award_label: p.award_label,
          is_excluded: p.is_excluded,
          is_visible_public: p.is_visible_public,
        })),
      },
      reason: parsed.data.reason || "Updated official ranking configuration.",
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({
      ok: true,
      officialResults: saved,
      session: updatedSession,
    });
  } catch (err) {
    console.error("[PUT /api/admin/results/official]", err);
    return NextResponse.json({ error: "Failed to save official results." }, { status: 500 });
  }
}
