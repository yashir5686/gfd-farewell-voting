"use client";

import {
  AlertTriangle,
  BarChart3,
  Clock,
  Fingerprint,
  Globe,
  ShieldCheck,
  Users,
  Vote,
} from "lucide-react";
import type {
  ActualVoteTotal,
  AdminOverviewStats,
  VotingSession,
} from "@/lib/types";
import { StatusPill } from "@/components/StatusPill";
import { CountdownClock } from "@/components/CountdownClock";
import { BrandButton } from "@/components/BrandButton";

interface AdminOverviewTabProps {
  session: VotingSession & { remainingMs: number };
  stats: AdminOverviewStats;
  actualTotals: ActualVoteTotal[];
  remainingMs: number;
  publicUrl: string;
  onNavigateTab: (tab: string) => void;
}

export function AdminOverviewTab({
  session,
  stats,
  actualTotals,
  remainingMs,
  publicUrl,
  onNavigateTab,
}: AdminOverviewTabProps) {
  const formatTs = (iso: string | null) => {
    if (!iso) return "—";
    try {
      return new Date(iso).toLocaleString();
    } catch {
      return iso;
    }
  };

  const statCards = [
    {
      label: "Total Contestants",
      value: stats.totalContestants,
      sub: `${stats.activeContestants} active on ballot`,
      icon: Users,
    },
    {
      label: "Registered Voter IDs",
      value: stats.totalVoterIdentifiers,
      sub: "Anonymous device sessions",
      icon: Fingerprint,
    },
    {
      label: "Submitted Ballots",
      value: stats.totalBallots,
      sub: `${stats.blockedDuplicates} duplicate signals`,
      icon: Vote,
    },
    {
      label: "Total Votes Cast",
      value: stats.totalVotesCast,
      sub: `${stats.suspiciousAttempts} suspicious flags`,
      icon: BarChart3,
    },
  ];

  const maxVotes = Math.max(1, ...actualTotals.map((a) => a.actual_votes));

  return (
    <div className="space-y-6">
      {/* Live Status Hero Card */}
      <div className={session.status === "active" ? "gfd-bezel-gold" : "gfd-bezel"}>
        <div className="gfd-bezel-inner p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <StatusPill status={session.status} resultsStatus={session.results_status} />
              <span className="rounded-full bg-white/[0.04] ring-1 ring-white/10 px-3 py-1 text-[10px] uppercase tracking-[0.2em] text-stone">
                Results: {session.results_status}
              </span>
            </div>
            <h2 className="font-serif text-3xl sm:text-4xl text-ivory">{session.title}</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1.5 text-xs text-stone pt-1">
              <p className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-gold" strokeWidth={1.5} />
                Started: <span className="text-ivory/85">{formatTs(session.started_at)}</span>
              </p>
              <p className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-gold" strokeWidth={1.5} />
                Ends: <span className="text-ivory/85">{formatTs(session.ends_at)}</span>
              </p>
              <p className="flex items-center gap-2 sm:col-span-2 truncate">
                <Globe className="h-3.5 w-3.5 text-gold shrink-0" strokeWidth={1.5} />
                QR URL:{" "}
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-gold-light underline underline-offset-4 truncate"
                >
                  {publicUrl}
                </a>
              </p>
            </div>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-4 shrink-0">
            {session.status === "active" && remainingMs > 0 ? (
              <CountdownClock remainingMs={remainingMs} label="Live Countdown" compact />
            ) : (
              <span className="text-xs uppercase tracking-[0.2em] text-stone tabular-nums">
                Default Window: {Math.round(session.duration_seconds / 60)}m{" "}
                {session.duration_seconds % 60 > 0 ? `${session.duration_seconds % 60}s` : ""}
              </span>
            )}
            <div className="flex flex-wrap gap-2.5">
              <BrandButton onClick={() => onNavigateTab("voting")} variant="gold">
                Voting Controls
              </BrandButton>
              <BrandButton onClick={() => onNavigateTab("results")} variant="outline">
                Manage Results
              </BrandButton>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map((card) => (
          <div key={card.label} className="gfd-bezel">
            <div className="gfd-bezel-inner p-5 flex flex-col gap-3 h-full">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase tracking-[0.2em] text-stone leading-tight">
                  {card.label}
                </span>
                <card.icon className="h-4 w-4 text-gold/80 shrink-0" strokeWidth={1.4} />
              </div>
              <p className="font-serif text-4xl text-ivory tabular-nums leading-none">
                {card.value}
              </p>
              <p className="text-[11px] text-stone-dim mt-auto">{card.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Private Live Standings Preview + Security Limitations Notice */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 gfd-bezel">
          <div className="gfd-bezel-inner p-6">
            <div className="flex items-center justify-between gap-4 mb-5">
              <div>
                <p className="text-[10px] uppercase tracking-[0.24em] text-gold font-medium">
                  Admin Private View
                </p>
                <h3 className="font-serif text-2xl text-ivory">Live Actual Vote Totals</h3>
              </div>
              <span className="rounded-full bg-white/[0.05] px-3 py-1 text-[10px] uppercase tracking-[0.18em] text-stone">
                Hidden From Public
              </span>
            </div>

            {actualTotals.length === 0 ? (
              <p className="text-sm text-stone py-8 text-center">
                No contestants added yet. Go to Contestants to set up your runway lineup.
              </p>
            ) : (
              <div className="space-y-3.5">
                {actualTotals.slice(0, 8).map((row) => (
                  <div key={row.contestant_id} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="text-ivory truncate">
                        <span className="text-gold/80 font-serif mr-2 tabular-nums">
                          #{row.natural_rank}
                        </span>
                        {row.contestant_name}
                      </span>
                      <span className="text-gold-light tabular-nums shrink-0">
                        {row.actual_votes} ({row.vote_percentage}%)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-gold-deep via-gold to-gold-light transition-all duration-700"
                        style={{
                          width: `${Math.max(0, (row.actual_votes / maxVotes) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="gfd-bezel">
          <div className="gfd-bezel-inner p-6 flex flex-col gap-4 h-full">
            <div className="flex items-center gap-2.5 text-amber-warn">
              <AlertTriangle className="h-5 w-5 shrink-0" strokeWidth={1.5} />
              <h3 className="font-serif text-xl text-ivory">
                Security &amp; Fair-Voting Limits
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-stone">
              This platform layers <strong className="text-ivory">HMAC-signed HTTP-only cookies</strong>,{" "}
              <strong className="text-ivory">persistent localStorage/IndexedDB device tokens</strong>,{" "}
              <strong className="text-ivory">browser fingerprint signals</strong>,{" "}
              <strong className="text-ivory">hashed IP velocity tracking</strong>,{" "}
              <strong className="text-ivory">Firestore ACID transactions</strong>, and{" "}
              <strong className="text-ivory">deterministic document-ID locks</strong>.
            </p>
            <div className="rounded-xl bg-white/[0.03] ring-1 ring-white/10 p-3.5 text-[11px] text-stone space-y-2 leading-relaxed">
              <p className="flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-gold shrink-0 mt-0.5" strokeWidth={1.4} />
                <span>
                  <strong className="text-ivory">Shared Venue Wi-Fi Safe:</strong> Multiple
                  guests on the same Wi-Fi IP are not blocked automatically.
                </span>
              </p>
              <p>
                <strong className="text-amber-warn">Honest Limitation:</strong> Browser and
                IP signals make repeat voting difficult, but cannot mathematically guarantee{" "}
                <em>one human, one vote</em> (for example, someone using incognito mode, a
                second phone, and mobile data can bypass anonymous browser checks). Review
                suspicious signals in the Voting Control tab.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
