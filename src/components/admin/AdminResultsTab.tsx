"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Award,
  CheckCircle2,
  Crown,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Save,
  ShieldCheck,
  X,
} from "lucide-react";
import type { ActualVoteTotal, VotingSession } from "@/lib/types";
import { BrandButton } from "@/components/BrandButton";

interface OfficialDraftRow {
  contestant_id: string;
  name: string;
  subtitle: string | null;
  photo_url: string | null;
  is_active: boolean;
  actual_votes: number;
  natural_rank: number;
  official_rank: number | null;
  award_label: string | null;
  is_excluded: boolean;
  is_visible_public: boolean;
  override_reason: string | null;
}

interface AdminResultsTabProps {
  onDataChanged: () => Promise<void>;
}

export function AdminResultsTab({ onDataChanged }: AdminResultsTabProps) {
  const [subView, setSubView] = useState<"official" | "actual">("official");
  const [session, setSession] = useState<VotingSession | null>(null);
  const [actualResults, setActualResults] = useState<ActualVoteTotal[]>([]);
  const [officialRows, setOfficialRows] = useState<OfficialDraftRow[]>([]);
  const [showVotesPublic, setShowVotesPublic] = useState(false);
  const [overrideReason, setOverrideReason] = useState("");
  const [previewOpen, setPreviewOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchResults = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/results", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load results.");
      const data = (await res.json()) as {
        session: VotingSession;
        actualResults: ActualVoteTotal[];
        officialResults: OfficialDraftRow[];
      };
      setSession(data.session);
      setActualResults(data.actualResults);
      setOfficialRows(data.officialResults);
      setShowVotesPublic(data.session.show_vote_counts_public);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load results.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void fetchResults(), 0);
    return () => window.clearTimeout(id);
  }, [fetchResults]);

  const recomputeRanks = (rows: OfficialDraftRow[]): OfficialDraftRow[] => {
    let rankCounter = 1;
    const defaultAwards: Record<number, string> = {
      1: "Winner",
      2: "First Runner-Up",
      3: "Second Runner-Up",
    };
    return rows.map((row) => {
      if (row.is_excluded) {
        return { ...row, official_rank: null, is_visible_public: false };
      }
      const nextRank = rankCounter++;
      const isAutoLabel =
        !row.award_label ||
        ["Winner", "First Runner-Up", "Second Runner-Up"].includes(row.award_label);
      return {
        ...row,
        official_rank: nextRank,
        award_label: isAutoLabel ? defaultAwards[nextRank] || null : row.award_label,
      };
    });
  };

  const moveRow = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= officialRows.length) return;
    const copy = [...officialRows];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setOfficialRows(recomputeRanks(copy));
  };

  const updateRow = (id: string, patch: Partial<OfficialDraftRow>) => {
    setOfficialRows((prev) => {
      const updated = prev.map((r) => (r.contestant_id === id ? { ...r, ...patch } : r));
      if (patch.is_excluded !== undefined) {
        return recomputeRanks(updated);
      }
      return updated;
    });
  };

  const resetToActualOrder = () => {
    const defaultAwards: Record<number, string> = {
      1: "Winner",
      2: "First Runner-Up",
      3: "Second Runner-Up",
    };
    const reset = [...actualResults].map((a, idx) => ({
      contestant_id: a.contestant_id,
      name: a.contestant_name,
      subtitle: a.contestant_subtitle,
      photo_url: a.photo_url,
      is_active: a.is_active,
      actual_votes: a.actual_votes,
      natural_rank: a.natural_rank,
      official_rank: idx + 1,
      award_label: defaultAwards[idx + 1] ?? null,
      is_excluded: false,
      is_visible_public: true,
      override_reason: "Reset to natural voting order.",
    }));
    setOfficialRows(reset);
    setNotice("Draft reset to natural voting order. Click Save Official Results to persist.");
  };

  const handleSaveOfficial = async () => {
    setBusy("save");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/results/official", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          show_vote_counts_public: showVotesPublic,
          reason: overrideReason.trim() || "Admin saved official results configuration.",
          results: officialRows.map((r) => ({
            contestant_id: r.contestant_id,
            official_rank: r.is_excluded ? null : r.official_rank,
            award_label: r.award_label?.trim() || null,
            is_excluded: r.is_excluded,
            is_visible_public: r.is_excluded ? false : r.is_visible_public,
            override_reason: r.override_reason || overrideReason.trim() || null,
          })),
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Could not save official results.");
      setNotice("Official results saved and recorded in the audit log.");
      setOverrideReason("");
      await fetchResults();
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleLifecycle = async (action: "approve" | "publish" | "unpublish" | "hide") => {
    const confirmMessages: Record<typeof action, string | null> = {
      approve: "Approve these official results for publication?",
      publish: "Publish official results publicly? Attendees will see the winners immediately.",
      unpublish: "Unpublish and hide results from the public website immediately?",
      hide: "Set results status to Hidden?",
    };
    const msg = confirmMessages[action];
    if (msg && !window.confirm(msg)) return;

    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/results/lifecycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || `Failed to ${action} results.`);
      setNotice(`Results status updated: ${action}.`);
      await fetchResults();
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs uppercase tracking-[0.2em] text-stone">
        <Loader2 className="h-4 w-4 animate-spin text-gold" /> Loading results...
      </div>
    );
  }

  const previewRows = officialRows
    .filter((r) => !r.is_excluded && r.is_visible_public && r.official_rank !== null)
    .sort((a, b) => (a.official_rank ?? 999) - (b.official_rank ?? 999));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
            Verification &amp; Publication
          </p>
          <h2 className="font-serif text-3xl text-ivory">Results &amp; Winner Control</h2>
        </div>

        <span
          className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[10px] uppercase tracking-[0.22em] font-semibold ring-1 ${
            session?.results_status === "published"
              ? "bg-emerald-live/15 text-emerald-live ring-emerald-live/40"
              : session?.results_status === "approved"
                ? "bg-gold/15 text-gold-light ring-gold/40"
                : "bg-white/[0.05] text-stone ring-white/15"
          }`}
        >
          {session?.results_status === "published" ? (
            <Crown className="h-3.5 w-3.5" />
          ) : (
            <Lock className="h-3.5 w-3.5" />
          )}
          Public Status: {session?.results_status || "hidden"}
        </span>
      </div>

      {error && (
        <div className="rounded-2xl bg-rose-alert/10 ring-1 ring-rose-alert/35 px-4 py-3 text-xs text-rose-alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-2xl bg-emerald-live/10 ring-1 ring-emerald-live/30 px-4 py-3 text-xs text-emerald-live">
          {notice}
        </div>
      )}

      {/* Publication Controls Bar */}
      <div className={session?.results_status === "published" ? "gfd-bezel-gold" : "gfd-bezel"}>
        <div className="gfd-bezel-inner p-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPreviewOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] ring-1 ring-white/15 px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-ivory hover:bg-white/[0.12] cursor-pointer"
          >
            <Eye className="h-3.5 w-3.5 text-gold" /> Preview Results
          </button>

          <button
            type="button"
            onClick={() => handleLifecycle("approve")}
            disabled={busy !== null || session?.status === "active"}
            className="inline-flex items-center gap-2 rounded-full bg-gold/15 ring-1 ring-gold/45 px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-gold-light hover:bg-gold/25 disabled:opacity-35 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" /> Approve Results
          </button>

          <button
            type="button"
            onClick={() => handleLifecycle("publish")}
            disabled={
              busy !== null ||
              session?.status === "active" ||
              (session?.results_status !== "approved" &&
                session?.results_status !== "unpublished")
            }
            className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-deep px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.15em] text-obsidian disabled:opacity-35 cursor-pointer"
          >
            <Crown className="h-3.5 w-3.5" /> Publish Results
          </button>

          <button
            type="button"
            onClick={() => handleLifecycle("unpublish")}
            disabled={busy !== null || session?.results_status !== "published"}
            className="inline-flex items-center gap-2 rounded-full bg-amber-warn/12 ring-1 ring-amber-warn/40 px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-amber-warn disabled:opacity-35 cursor-pointer"
          >
            <EyeOff className="h-3.5 w-3.5" /> Unpublish
          </button>

          <button
            type="button"
            onClick={() => handleLifecycle("hide")}
            disabled={busy !== null || session?.results_status === "hidden"}
            className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] ring-1 ring-white/12 px-4 py-2 text-[11px] uppercase tracking-[0.15em] text-stone hover:text-ivory disabled:opacity-35 cursor-pointer"
          >
            Keep Hidden
          </button>
        </div>
      </div>

      {session?.status === "active" && (
        <div className="rounded-2xl bg-amber-warn/[0.08] ring-1 ring-amber-warn/30 px-4 py-3 text-xs text-amber-warn">
          Voting is currently active. Stop voting (or wait for the timer to expire) before
          approving or publishing final results.
        </div>
      )}

      {/* Strict Two-View Switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setSubView("official")}
          className={`rounded-full px-5 py-2.5 text-xs uppercase tracking-[0.18em] font-medium transition-all cursor-pointer ${
            subView === "official"
              ? "bg-gold/18 text-gold-light ring-1 ring-gold/45"
              : "bg-white/[0.04] text-stone ring-1 ring-white/10 hover:text-ivory"
          }`}
        >
          2. Official Published Results (Editable)
        </button>
        <button
          type="button"
          onClick={() => setSubView("actual")}
          className={`rounded-full px-5 py-2.5 text-xs uppercase tracking-[0.18em] font-medium transition-all cursor-pointer ${
            subView === "actual"
              ? "bg-emerald-live/15 text-emerald-live ring-1 ring-emerald-live/40"
              : "bg-white/[0.04] text-stone ring-1 ring-white/10 hover:text-ivory"
          }`}
        >
          1. Actual Voting Results (Read-Only DB Totals)
        </button>
      </div>

      {subView === "actual" ? (
        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-2 text-emerald-live text-[10px] uppercase tracking-[0.24em] font-semibold">
                  <ShieldCheck className="h-4 w-4" /> Immutable Source of Truth
                </div>
                <h3 className="font-serif text-2xl text-ivory mt-1">
                  Actual Database Vote Totals
                </h3>
                <p className="text-xs text-stone mt-1">
                  Calculated directly from immutable vote rows. These numbers can never be
                  altered or overwritten by ranking controls.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.2em] text-stone">
                    <th className="py-2.5 pr-4">Natural Rank</th>
                    <th className="py-2.5 pr-4">Contestant</th>
                    <th className="py-2.5 pr-4">Outfit / Note</th>
                    <th className="py-2.5 pr-4 text-right">Actual Votes</th>
                    <th className="py-2.5 text-right">Share</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {actualResults.map((row) => (
                    <tr key={row.contestant_id}>
                      <td className="py-3.5 pr-4 font-serif text-xl text-emerald-live tabular-nums">
                        #{row.natural_rank}
                      </td>
                      <td className="py-3.5 pr-4 text-ivory font-medium">{row.contestant_name}</td>
                      <td className="py-3.5 pr-4 text-stone">{row.contestant_subtitle || "—"}</td>
                      <td className="py-3.5 pr-4 text-right font-semibold text-ivory tabular-nums text-sm">
                        {row.actual_votes}
                      </td>
                      <td className="py-3.5 text-right text-stone tabular-nums">
                        {row.vote_percentage}%
                      </td>
                    </tr>
                  ))}
                  {actualResults.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-stone">
                        No contestants found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="gfd-bezel-gold">
          <div className="gfd-bezel-inner p-5 sm:p-6 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif text-2xl text-ivory">
                  Official Public Ranking &amp; Winners
                </h3>
                <p className="text-xs text-stone mt-1">
                  Separate from actual vote totals. Changes are recorded in the immutable audit
                  log with admin ID, timestamp, previous value, and new value.
                </p>
              </div>
              <button
                type="button"
                onClick={resetToActualOrder}
                className="rounded-full bg-white/[0.05] ring-1 ring-white/15 px-4 py-2 text-[10px] uppercase tracking-[0.18em] text-ivory hover:bg-white/[0.1] shrink-0 cursor-pointer"
              >
                Reset to Natural Order
              </button>
            </div>

            <div className="space-y-3">
              {officialRows.map((row, idx) => (
                <div
                  key={row.contestant_id}
                  className={`rounded-2xl p-4 ring-1 transition-all flex flex-col lg:flex-row lg:items-center gap-4 ${
                    row.is_excluded
                      ? "bg-rose-alert/[0.04] ring-rose-alert/20 opacity-70"
                      : "bg-white/[0.03] ring-white/10"
                  }`}
                >
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    <div className="flex flex-col gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveRow(idx, -1)}
                        disabled={idx === 0}
                        className="h-6 w-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        aria-label={`Move ${row.name} up`}
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveRow(idx, 1)}
                        disabled={idx === officialRows.length - 1}
                        className="h-6 w-6 rounded-full bg-white/[0.06] hover:bg-white/[0.15] disabled:opacity-25 flex items-center justify-center cursor-pointer"
                        aria-label={`Move ${row.name} down`}
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>

                    <span className="font-serif text-2xl text-gold-light w-10 text-center tabular-nums shrink-0">
                      {row.is_excluded ? "—" : `#${row.official_rank ?? idx + 1}`}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p className="font-serif text-xl text-ivory truncate">{row.name}</p>
                      <p className="text-[11px] text-stone tabular-nums">
                        Actual DB: <strong className="text-ivory/80">{row.actual_votes}</strong>{" "}
                        votes (Natural #{row.natural_rank})
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      type="text"
                      value={row.award_label || ""}
                      onChange={(e) =>
                        updateRow(row.contestant_id, { award_label: e.target.value })
                      }
                      disabled={row.is_excluded}
                      placeholder="Award label (e.g., Winner)"
                      className="w-44 rounded-xl bg-velvet px-3 py-2 text-xs text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none disabled:opacity-40"
                    />

                    <label className="inline-flex items-center gap-1.5 text-[11px] text-stone cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={row.is_visible_public}
                        disabled={row.is_excluded}
                        onChange={(e) =>
                          updateRow(row.contestant_id, { is_visible_public: e.target.checked })
                        }
                        className="accent-gold"
                      />
                      Show publicly
                    </label>

                    <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-alert/90 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={row.is_excluded}
                        onChange={(e) =>
                          updateRow(row.contestant_id, { is_excluded: e.target.checked })
                        }
                        className="accent-rose-alert"
                      />
                      Exclude
                    </label>
                  </div>
                </div>
              ))}
              {officialRows.length === 0 && (
                <p className="text-sm text-stone text-center py-8">No contestants yet.</p>
              )}
            </div>

            {/* Settings & Save */}
            <div className="pt-4 border-t border-white/[0.08] flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="flex items-center gap-2.5 text-xs text-ivory cursor-pointer select-none rounded-xl bg-white/[0.03] ring-1 ring-white/10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={showVotesPublic}
                    onChange={(e) => setShowVotesPublic(e.target.checked)}
                    className="accent-gold h-4 w-4"
                  />
                  Display vote counts on the public results page (off keeps vote totals private)
                </label>

                <input
                  type="text"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="Optional audit note / reason for any ranking adjustment"
                  className="rounded-xl bg-velvet px-4 py-3 text-xs text-ivory ring-1 ring-white/10 focus:ring-gold/50 focus:outline-none"
                />
              </div>

              <div className="flex justify-end">
                <BrandButton onClick={handleSaveOfficial} disabled={busy !== null}>
                  {busy === "save" ? "Saving..." : "Save Official Results"}
                </BrandButton>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Preview Modal */}
      {previewOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="gfd-bezel-gold w-full max-w-2xl max-h-[90dvh] overflow-y-auto">
            <div className="gfd-bezel-inner p-6 sm:p-8 space-y-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
                    Private Admin Preview
                  </p>
                  <h3 className="font-serif text-3xl text-ivory mt-1">
                    Public Results Appearance
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="h-9 w-9 rounded-full bg-white/[0.06] text-stone hover:text-ivory flex items-center justify-center cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs text-stone">
                Vote counts visibility:{" "}
                <strong className="text-ivory">
                  {showVotesPublic ? "Shown publicly" : "Hidden from public"}
                </strong>
                . Attendees will NOT see this until you Approve and Publish.
              </p>

              <div className="space-y-3">
                {previewRows.map((row) => (
                  <div
                    key={row.contestant_id}
                    className={`flex items-center gap-4 rounded-2xl p-4 ring-1 ${
                      row.official_rank === 1
                        ? "bg-gold/12 ring-gold/45"
                        : "bg-white/[0.03] ring-white/10"
                    }`}
                  >
                    <div className="h-10 w-10 rounded-full bg-gold/15 text-gold-light flex items-center justify-center shrink-0 font-serif text-lg">
                      {row.official_rank === 1 ? (
                        <Crown className="h-4.5 w-4.5" />
                      ) : (
                        <Award className="h-4 w-4" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-[10px] uppercase tracking-[0.22em] text-gold">
                        #{row.official_rank} {row.award_label ? `· ${row.award_label}` : ""}
                      </p>
                      <p className="font-serif text-2xl text-ivory truncate">{row.name}</p>
                    </div>
                    {showVotesPublic && (
                      <span className="text-xs font-medium text-gold-light tabular-nums">
                        {row.actual_votes} votes
                      </span>
                    )}
                  </div>
                ))}
                {previewRows.length === 0 && (
                  <p className="text-xs text-stone text-center py-6">
                    No visible contestants selected for publication.
                  </p>
                )}
              </div>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  className="rounded-full bg-white/[0.06] px-5 py-2 text-xs uppercase tracking-[0.18em] text-ivory cursor-pointer inline-flex items-center gap-2"
                >
                  <Save className="h-3.5 w-3.5 hidden" /> Close Preview
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
