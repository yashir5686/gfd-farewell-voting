import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminApi } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { getSecuritySecrets } from "@/lib/env";
import { extractClientIp, hashIpAddress } from "@/lib/crypto";

export const dynamic = "force-dynamic";

const lifecycleSchema = z.object({
  action: z.enum(["approve", "publish", "unpublish", "hide"]),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (!auth.ok) return auth.response;

  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = lifecycleSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid results lifecycle action." }, { status: 400 });
    }

    const db = await getDb();
    const [session, serverNowIso] = await Promise.all([
      db.getCurrentSession(),
      db.getServerNow(),
    ]);
    const action = parsed.data.action;

    if ((action === "approve" || action === "publish") && session.status === "active") {
      return NextResponse.json(
        { error: "Stop or wait for voting to end before approving or publishing results." },
        { status: 409 }
      );
    }

    let updated = session;

    if (action === "approve") {
      // Snapshot genuine totals and ensure official rows exist if admin hasn't saved custom overrides
      await db.refreshActualVoteSnapshot(session.id);
      const existingPub = await db.getPublishedResults(session.id);
      const actualTotals = await db.getActualVoteTotals(session.id);
      const actualMap = new Map(actualTotals.map((a) => [a.contestant_id, a.actual_votes]));

      if (existingPub.length === 0 && actualTotals.length > 0) {
        const defaultAwards: Record<number, string> = {
          1: "Winner",
          2: "First Runner-Up",
          3: "Second Runner-Up",
        };
        await db.replacePublishedResults(
          session.id,
          actualTotals.map((a, idx) => ({
            contestant_id: a.contestant_id,
            official_rank: idx + 1,
            award_label: defaultAwards[idx + 1] ?? null,
            is_excluded: false,
            is_visible_public: true,
            override_reason: "Auto-initialized from actual voting totals at approval.",
            actual_votes_at_publish: a.actual_votes,
          })),
          auth.admin.id
        );
      } else if (existingPub.length > 0) {
        // Refresh the read-only actual vote reference copy without changing official rankings
        await db.replacePublishedResults(
          session.id,
          existingPub.map((p) => ({
            contestant_id: p.contestant_id,
            official_rank: p.official_rank,
            award_label: p.award_label,
            is_excluded: p.is_excluded,
            is_visible_public: p.is_visible_public,
            override_reason: p.override_reason,
            actual_votes_at_publish: actualMap.get(p.contestant_id) ?? 0,
          })),
          auth.admin.id
        );
      }

      updated = await db.updateSession(session.id, {
        results_status: "approved",
        approved_at: serverNowIso,
        approved_by: auth.admin.id,
      });
    } else if (action === "publish") {
      if (session.results_status !== "approved" && session.results_status !== "unpublished") {
        return NextResponse.json(
          { error: "Please approve the official results before publishing them publicly." },
          { status: 409 }
        );
      }
      updated = await db.updateSession(session.id, {
        results_status: "published",
        published_at: serverNowIso,
        published_by: auth.admin.id,
      });
    } else if (action === "unpublish") {
      updated = await db.updateSession(session.id, {
        results_status: "unpublished",
      });
    } else if (action === "hide") {
      updated = await db.updateSession(session.id, {
        results_status: "hidden",
      });
    }

    const secrets = getSecuritySecrets();
    await db.appendAuditLog({
      adminId: auth.admin.id,
      adminEmail: auth.admin.email,
      action: `results.${action}`,
      entityType: "voting_session",
      entityId: session.id,
      previousValue: { results_status: session.results_status },
      newValue: { results_status: updated.results_status },
      reason: parsed.data.reason || `Administrator executed results action: ${action}`,
      ipHash: hashIpAddress(secrets.ipHash, extractClientIp(request.headers)),
    });

    return NextResponse.json({ ok: true, session: updated });
  } catch (err) {
    console.error("[POST /api/admin/results/lifecycle]", err);
    return NextResponse.json({ error: "Failed to update results status." }, { status: 500 });
  }
}
