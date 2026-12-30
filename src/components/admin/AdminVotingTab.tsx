"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Download,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
} from "lucide-react";
import type {
  ActualVoteTotal,
  AdminOverviewStats,
  BallotActivityRow,
  VoteAttemptRow,
  VotingSession,
} from "@/lib/types";
import { CountdownClock } from "@/components/CountdownClock";
import { StatusPill } from "@/components/StatusPill";

interface AdminVotingTabProps {
  session: VotingSession & { remainingMs: number };
  stats: AdminOverviewStats;
  actualTotals: ActualVoteTotal[];
  remainingMs: number;
  onDataChanged: () => Promise<void>;
}

export function AdminVotingTab({
  session,
  stats,
  actualTotals,
  remainingMs,
  onDataChanged,
}: AdminVotingTabProps) {
  const [durationMinutes, setDurationMinutes] = useState(
    String(Math.round(session.duration_seconds / 60) || 5)
  );
  const strictFp = session.strict_fingerprint_mode;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [recentBallots, setRecentBallots] = useState<BallotActivityRow[]>([]);
  const [attempts, setAttempts] = useState<VoteAttemptRow[]>([]);
  const [suspiciousOnly, setSuspiciousOnly] = useState(true);

  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetReason, setResetReason] = useState("");

  const fetchActivity = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/admin/activity?suspicious=${suspiciousOnly ? "1" : "0"}`,
        { cache: "no-store" }
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        recentBallots: BallotActivityRow[];
        attempts: VoteAttemptRow[];
      };
      setRecentBallots(data.recentBallots);
      setAttempts(data.attempts);
    } catch {
      // ignore transient error
    }
  }, [suspiciousOnly]);

  useEffect(() => {
    const initial = window.setTimeout(() => void fetchActivity(), 0);
    const timer = window.setInterval(() => void fetchActivity(), 4000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, [fetchActivity]);

  const parseDurationSeconds = () => {
    const mins = Number.parseFloat(durationMinutes);
    if (Number.isNaN(mins) || mins < 0.5 || mins > 1440) {
      return null;
    }
    return Math.round(mins * 60);
  };

  const runAction = async (
    key: string,
    url: string,
    method: "POST" | "PATCH",
    body?: Record<string, unknown>,
    successMsg?: string
  ) => {
    setBusy(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error || "Action failed.");
      setNotice(successMsg || "Action completed.");
      await onDataChanged();
      await fetchActivity();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(null);
    }
  };

  const handleStart = () => {
    const secs = parseDurationSeconds();
    if (!secs) {
      setError("Duration must be between 0.5 minutes (30s) and 1440 minutes.");
      return;
    }
    void runAction(
      "start",
      "/api/admin/session/start",
      "POST",
      { durationSeconds: secs },
      `Voting started for ${durationMinutes} minute(s).`
    );
  };

  const handleStop = () => {
    if (!window.confirm("Stop voting immediately for all attendees?")) return;
    void runAction("stop", "/api/admin/session/stop", "POST", {}, "Voting stopped.");
  };

  const handleRestart = () => {
    const secs = parseDurationSeconds();
    if (!secs) {
      setError("Duration must be between 0.5 minutes (30s) and 1440 minutes.");
      return;
    }
    if (
      !window.confirm(
        `Restart the voting timer for ${durationMinutes} minute(s)? Existing ballots are preserved and results are hidden again. (Use Reset Voting to clear all votes.)`
      )
    ) {
      return;
    }
    void runAction(
      "restart",
      "/api/admin/session/restart",
      "POST",
      { durationSeconds: secs },
      "Voting timer restarted."
    );
  };

  const handleSaveDuration = () => {
    const secs = parseDurationSeconds();
    if (!secs) {
      setError("Enter a valid duration between 0.5 and 1440 minutes.");
      return;
    }
    void runAction(
      "duration",
      "/api/admin/session/settings",
      "PATCH",
      { duration_seconds: secs },
      "Default voting duration updated."
    );
  };

  const handleToggleStrict = () => {
    const next = !strictFp;
    void runAction(
      "strict",
      "/api/admin/session/settings",
      "PATCH",
      { strict_fingerprint_mode: next },
      next
        ? "Strict fingerprint mode enabled (identical FP+IP+UA will be blocked)."
        : "Balanced venue Wi-Fi mode enabled (identical phones on shared Wi-Fi are flagged, not blocked)."
    );
  };

  const handleConfirmReset = async () => {
    if (resetConfirmText !== "RESET") return;
    await runAction(
      "reset",
      "/api/admin/session/reset",
      "POST",
      { confirm: "RESET", reason: resetReason },
      "Voting session fully reset. Previous counts were recorded in the audit log."
    );
    setResetModalOpen(false);
    setResetConfirmText("");
    setResetReason("");
  };

  const handlePurgeIps = () => {
    void runAction(
      "purge",
      "/api/admin/privacy/purge-ips",
      "POST",
      {},
      "Expired hashed IP records purged."
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
            Server-Clock Control
          </p>
          <h2 className="font-serif text-3xl text-ivory">Voting Session Controls</h2>
        </div>
        <StatusPill status={session.status} resultsStatus={session.results_status} />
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

      {/* Primary Timer & Controls */}
      <div className={session.status === "active" ? "gfd-bezel-gold" : "gfd-bezel"}>
        <div className="gfd-bezel-inner p-6 space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
            <div className="space-y-2">
              <label
                htmlFor="duration-mins"
                className="block text-[10px] uppercase tracking-[0.22em] text-stone"
              >
                Voting Duration (Minutes)
              </label>
              <div className="flex items-center gap-2.5">
                <input
                  id="duration-mins"
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="1440"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="w-28 rounded-xl bg-velvet px-4 py-2.5 text-sm text-ivory tabular-nums ring-1 ring-white/10 focus:ring-gold/55 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveDuration}
                  disabled={busy !== null}
                  className="rounded-full bg-white/[0.06] hover:bg-white/[0.12] px-4 py-2.5 text-[11px] uppercase tracking-[0.16em] text-ivory cursor-pointer disabled:opacity-40"
                >
                  Save Default
                </button>
              </div>
              <p className="text-[11px] text-stone-dim">
                Default: 5 minutes. Controlled strictly by backend server clock &amp; Firestore transactions.
              </p>
            </div>

            {session.status === "active" && remainingMs > 0 ? (
              <CountdownClock remainingMs={remainingMs} label="Synchronized Timer" />
            ) : (
              <div className="rounded-2xl bg-white/[0.03] ring-1 ring-white/10 px-6 py-4 text-center">
                <p className="text-[10px] uppercase tracking-[0.22em] text-stone">
                  Ballots Recorded
                </p>
                <p className="font-serif text-4xl text-gold-light tabular-nums mt-1">
                  {stats.totalBallots}
                </p>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-3 pt-2 border-t border-white/[0.06]">
            <button
              type="button"
              onClick={handleStart}
              disabled={busy !== null || session.status === "active"}
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-gold-light via-gold to-gold-deep px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-obsidian disabled:opacity-35 cursor-pointer"
            >
              {busy === "start" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              Start Voting
            </button>

            <button
              type="button"
              onClick={handleStop}
              disabled={busy !== null || session.status !== "active"}
              className="inline-flex items-center gap-2 rounded-full bg-amber-warn/15 ring-1 ring-amber-warn/40 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-amber-warn disabled:opacity-35 cursor-pointer"
            >
              {busy === "stop" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
              Stop Voting
            </button>

            <button
              type="button"
              onClick={handleRestart}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] ring-1 ring-white/15 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-ivory hover:bg-white/[0.12] disabled:opacity-35 cursor-pointer"
            >
              {busy === "restart" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              Restart Timer
            </button>

            <button
              type="button"
              onClick={() => setResetModalOpen(true)}
              disabled={busy !== null}
              className="inline-flex items-center gap-2 rounded-full bg-rose-alert/12 ring-1 ring-rose-alert/40 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-rose-alert hover:bg-rose-alert/20 disabled:opacity-35 cursor-pointer ml-auto"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Reset Voting
            </button>
          </div>
        </div>
      </div>

      {/* Security Controls & CSV Exports */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-serif text-2xl text-ivory">Anti-Duplicate Mode</h3>
                <p className="text-xs text-stone mt-1">
                  {strictFp
                    ? "Strict: blocks matching fingerprint + IP + UA even if cookies are cleared."
                    : "Balanced (Recommended): allows shared venue Wi-Fi attendees; flags suspicious matches."}
                </p>
              </div>
              <button
                type="button"
                onClick={handleToggleStrict}
                disabled={busy === "strict"}
                className={`rounded-full px-4 py-2 text-[10px] uppercase tracking-[0.2em] font-semibold ring-1 shrink-0 cursor-pointer ${
                  strictFp
                    ? "bg-rose-alert/15 text-rose-alert ring-rose-alert/40"
                    : "bg-gold/15 text-gold-light ring-gold/40"
                }`}
              >
                {strictFp ? "Strict" : "Balanced"}
              </button>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-stone">
                Retained hashed IPs: <span className="text-ivory tabular-nums">{stats.ipHashesRetained}</span>{" "}
                &middot; Late rejections: <span className="text-ivory tabular-nums">{stats.lateAttempts}</span>
              </div>
              <button
                type="button"
                onClick={handlePurgeIps}
                disabled={busy === "purge"}
                className="rounded-full bg-white/[0.05] ring-1 ring-white/15 px-3.5 py-1.5 text-[10px] uppercase tracking-[0.18em] text-ivory hover:bg-white/[0.1] cursor-pointer"
              >
                Purge Expired IPs
              </button>
            </div>
          </div>
        </div>

        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6 space-y-4">
            <h3 className="font-serif text-2xl text-ivory">CSV Exports</h3>
            <p className="text-xs text-stone">
              Download spreadsheets with Excel formula-injection protection enabled.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: "Actual Totals", type: "summary" },
                { label: "Official vs Actual", type: "official" },
                { label: "Anonymous Ballots", type: "ballots" },
                { label: "Vote Attempts", type: "attempts" },
              ].map((exp) => (
                <a
                  key={exp.type}
                  href={`/api/admin/export?type=${exp.type}`}
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-white/[0.04] hover:bg-gold/12 ring-1 ring-white/12 hover:ring-gold/40 px-3 py-2.5 text-[11px] uppercase tracking-[0.14em] text-ivory transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-gold" strokeWidth={1.5} />
                  {exp.label}
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Live Individual Contestant Totals */}
      <div className="gfd-bezel">
        <div className="gfd-bezel-inner p-6">
          <h3 className="font-serif text-2xl text-ivory mb-4">
            Live Contestant Vote Totals (Private)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-[0.2em] text-stone">
                  <th className="py-2.5 pr-4">Rank</th>
                  <th className="py-2.5 pr-4">Contestant</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 pr-4 text-right">Votes</th>
                  <th className="py-2.5 text-right">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {actualTotals.map((row) => (
                  <tr key={row.contestant_id}>
                    <td className="py-3 pr-4 font-serif text-base text-gold tabular-nums">
                      #{row.natural_rank}
                    </td>
                    <td className="py-3 pr-4 text-ivory font-medium">{row.contestant_name}</td>
                    <td className="py-3 pr-4 text-stone">
                      {row.is_active ? "Active" : "Inactive"}
                    </td>
                    <td className="py-3 pr-4 text-right font-semibold text-gold-light tabular-nums">
                      {row.actual_votes}
                    </td>
                    <td className="py-3 text-right text-stone tabular-nums">
                      {row.vote_percentage}%
                    </td>
                  </tr>
                ))}
                {actualTotals.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-stone">
                      No contestants yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Recent Ballots & Suspicious Repeat Attempts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6">
            <h3 className="font-serif text-2xl text-ivory mb-4">Recent Ballots</h3>
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {recentBallots.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-mono text-gold-light">{b.receipt_code}</p>
                    <p className="text-[10px] text-stone-dim">
                      {new Date(b.submitted_at).toLocaleTimeString()} · {b.vote_count} votes
                    </p>
                  </div>
                  <div className="text-right">
                    {b.risk_flags.length > 0 ? (
                      <span className="rounded-full bg-amber-warn/15 text-amber-warn ring-1 ring-amber-warn/30 px-2.5 py-0.5 text-[10px]">
                        Flagged ({b.risk_score})
                      </span>
                    ) : (
                      <span className="text-[10px] text-emerald-live">Clean</span>
                    )}
                  </div>
                </div>
              ))}
              {recentBallots.length === 0 && (
                <p className="text-xs text-stone text-center py-6">No ballots submitted yet.</p>
              )}
            </div>
          </div>
        </div>

        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4.5 w-4.5 text-amber-warn" strokeWidth={1.5} />
                <h3 className="font-serif text-2xl text-ivory">Repeat &amp; Security Attempts</h3>
              </div>
              <button
                type="button"
                onClick={() => setSuspiciousOnly((prev) => !prev)}
                className="text-[10px] uppercase tracking-[0.18em] text-gold underline underline-offset-4 cursor-pointer"
              >
                {suspiciousOnly ? "Show All" : "Suspicious Only"}
              </button>
            </div>
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {attempts.map((a) => (
                <div
                  key={a.id}
                  className="rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`uppercase text-[9px] tracking-[0.18em] font-semibold px-2 py-0.5 rounded-full ${
                        a.severity === "high"
                          ? "bg-rose-alert/15 text-rose-alert"
                          : a.severity === "warning"
                            ? "bg-amber-warn/15 text-amber-warn"
                            : "bg-white/[0.06] text-stone"
                      }`}
                    >
                      {a.attempt_type.replace(/_/g, " ")}
                    </span>
                    <span className="text-[10px] text-stone-dim">
                      {new Date(a.created_at).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-[11px] text-stone leading-snug">{a.reason}</p>
                </div>
              ))}
              {attempts.length === 0 && (
                <p className="text-xs text-stone text-center py-6">
                  No suspicious attempts detected yet.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Destructive Reset Confirmation Modal */}
      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="gfd-bezel w-full max-w-md border-rose-alert/40">
            <div className="gfd-bezel-inner p-6 space-y-4">
              <h3 className="font-serif text-3xl text-rose-alert">Reset Voting Session</h3>
              <p className="text-xs text-stone leading-relaxed">
                This permanently clears all submitted ballots, individual votes, voter
                identifiers, and published results for the current session. Contestants are kept.
                A permanent summary is saved in the immutable audit log.
              </p>
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-[0.2em] text-stone">
                  Reason (optional)
                </label>
                <input
                  type="text"
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder="e.g., Rehearsal test reset before live event"
                  className="w-full rounded-xl bg-velvet px-4 py-2.5 text-xs text-ivory ring-1 ring-white/10 focus:ring-rose-alert/50 focus:outline-none"
                />
              </div>
              <div className="space-y-2">
                <label className="text-[10px] uppercase tracking-[0.2em] text-rose-alert">
                  Type RESET to confirm
                </label>
                <input
                  type="text"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="RESET"
                  className="w-full rounded-xl bg-velvet px-4 py-2.5 text-sm font-mono text-ivory ring-1 ring-rose-alert/35 focus:outline-none"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setResetModalOpen(false);
                    setResetConfirmText("");
                  }}
                  className="rounded-full px-4 py-2 text-xs uppercase tracking-[0.18em] text-stone cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={resetConfirmText !== "RESET" || busy === "reset"}
                  onClick={handleConfirmReset}
                  className="rounded-full bg-rose-alert px-5 py-2 text-xs font-semibold uppercase tracking-[0.16em] text-obsidian disabled:opacity-35 cursor-pointer"
                >
                  {busy === "reset" ? "Resetting..." : "Confirm Reset"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
