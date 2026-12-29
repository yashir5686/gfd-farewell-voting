"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Award, Clock, Crown, Loader2, Sparkles } from "lucide-react";
import { createClient } from "@supabase/supabase-js";
import type { PublicResultItem } from "@/lib/types";
import { PublicHeader } from "@/components/PublicHeader";
import { BrandButton } from "@/components/BrandButton";
import { useLiveVotingState } from "@/hooks/useLiveVotingState";

interface ResultsApiPayload {
  configured: boolean;
  status: "not_started" | "voting_active" | "pending" | "published";
  message: string;
  showVoteCounts: boolean;
  publishedAt?: string | null;
  settings?: {
    brandName: string;
    eventTitle: string;
    logoUrl: string | null;
  };
  results: PublicResultItem[];
}

export default function ResultsPage() {
  const { state, remainingMs } = useLiveVotingState();
  const [data, setData] = useState<ResultsApiPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const loadResults = useCallback(async () => {
    try {
      const res = await fetch("/api/results", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as ResultsApiPayload;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadResults();
    const interval = window.setInterval(() => void loadResults(), 4000);
    return () => window.clearInterval(interval);
  }, [loadResults]);

  // Refetch immediately whenever public state flips resultsStatus to published
  const rtEnabled = state?.realtime?.enabled;
  const rtUrl = state?.realtime?.supabaseUrl;
  const rtAnon = state?.realtime?.supabaseAnonKey;
  useEffect(() => {
    if (!rtEnabled || !rtUrl || !rtAnon) return;
    const supabase = createClient(rtUrl, rtAnon);
    const channel = supabase
      .channel("gfd-results-sync")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "voting_sessions" },
        () => void loadResults()
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [rtEnabled, rtUrl, rtAnon, loadResults]);

  useEffect(() => {
    if (state?.session.resultsStatus) {
      void loadResults();
    }
  }, [state?.session.resultsStatus, loadResults]);

  const brandName = data?.settings?.brandName || state?.settings.brandName || "Ghori Fashion Designer";
  const eventTitle = data?.settings?.eventTitle || state?.settings.eventTitle || "Farewell Event & Fashion Show";
  const logoUrl = data?.settings?.logoUrl || state?.settings.logoUrl || null;
  const isVotingOpen = state?.session.status === "active" && remainingMs > 0;

  const published = data?.status === "published" && (data.results?.length ?? 0) > 0;
  const winner = published ? data.results.find((r) => r.official_rank === 1) || data.results[0] : null;
  const runnerUp1 = published ? data.results.find((r) => r.official_rank === 2) : null;
  const runnerUp2 = published ? data.results.find((r) => r.official_rank === 3) : null;
  const topIds = new Set(
    [winner?.contestant_id, runnerUp1?.contestant_id, runnerUp2?.contestant_id].filter(Boolean)
  );
  const restRankings = published ? data.results.filter((r) => !topIds.has(r.contestant_id)) : [];

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <PublicHeader
        brandName={brandName}
        logoUrl={logoUrl}
        isActive={isVotingOpen}
        remainingMs={remainingMs}
      />

      <main className="flex-1 w-full px-4 sm:px-6 pt-6 sm:pt-10 pb-20">
        <div className="mx-auto max-w-5xl">
          {loading ? (
            <div className="py-32 flex flex-col items-center gap-4 text-stone">
              <Loader2 className="h-6 w-6 animate-spin text-gold" strokeWidth={1.5} />
              <p className="text-xs uppercase tracking-[0.22em]">Checking results status...</p>
            </div>
          ) : !published ? (
            <div className="mx-auto max-w-lg py-16 sm:py-24">
              <div className="gfd-bezel">
                <div className="gfd-bezel-inner px-6 py-12 sm:px-10 text-center flex flex-col items-center gap-5">
                  <div className="h-14 w-14 rounded-full bg-gold/10 ring-1 ring-gold/30 flex items-center justify-center text-gold-light">
                    {data?.status === "voting_active" ? (
                      <Sparkles className="h-6 w-6 animate-pulse" strokeWidth={1.4} />
                    ) : (
                      <Clock className="h-6 w-6" strokeWidth={1.4} />
                    )}
                  </div>
                  <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium">
                    {eventTitle}
                  </p>
                  <h1 className="font-serif text-3xl sm:text-4xl text-ivory">
                    {data?.status === "not_started"
                      ? "Awaiting Voting"
                      : data?.status === "voting_active"
                        ? "Voting In Progress"
                        : "Results Pending"}
                  </h1>
                  <p className="text-sm text-stone leading-relaxed max-w-sm">
                    {data?.message || "Voting has ended. Results will be announced shortly."}
                  </p>
                  {data?.status === "voting_active" && (
                    <BrandButton href="/vote" fullWidth className="mt-2">
                      Cast Your Vote
                    </BrandButton>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-10 sm:space-y-12">
              {/* Winner Announcement Header */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.9, ease: [0.32, 0.72, 0, 1] }}
                className="text-center space-y-3"
              >
                <span className="inline-flex items-center gap-2 rounded-full bg-gold/15 ring-1 ring-gold/45 px-4 py-1.5 text-[10px] uppercase tracking-[0.28em] text-gold-light font-medium">
                  <Crown className="h-3.5 w-3.5" strokeWidth={1.6} />
                  Official Announcement
                </span>
                <h1 className="font-serif text-4xl sm:text-6xl lg:text-7xl leading-[1.0] gfd-gold-text italic">
                  And The Winners Are
                </h1>
                <p className="text-xs sm:text-sm uppercase tracking-[0.2em] text-stone">
                  {brandName} &middot; {eventTitle}
                </p>
              </motion.div>

              {/* Podium Showcase */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-end">
                {/* First Runner-Up (left on desktop, 2nd on mobile) */}
                {runnerUp1 && (
                  <motion.div
                    initial={{ opacity: 0, y: 36, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.85, delay: 0.45, ease: [0.32, 0.72, 0, 1] }}
                    className="order-2 md:order-1"
                  >
                    <PodiumCard
                      item={runnerUp1}
                      fallbackLabel="First Runner-Up"
                      showVotes={Boolean(data.showVoteCounts)}
                      tier="silver"
                    />
                  </motion.div>
                )}

                {/* Final Winner (center elevated on desktop, 1st on mobile) */}
                {winner && (
                  <motion.div
                    initial={{ opacity: 0, y: 44, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 1.0, delay: 0.2, ease: [0.32, 0.72, 0, 1] }}
                    className="order-1 md:order-2 md:-translate-y-4"
                  >
                    <PodiumCard
                      item={winner}
                      fallbackLabel="Winner"
                      showVotes={Boolean(data.showVoteCounts)}
                      tier="gold"
                    />
                  </motion.div>
                )}

                {/* Second Runner-Up (right on desktop, 3rd on mobile) */}
                {runnerUp2 && (
                  <motion.div
                    initial={{ opacity: 0, y: 36, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.85, delay: 0.65, ease: [0.32, 0.72, 0, 1] }}
                    className="order-3"
                  >
                    <PodiumCard
                      item={runnerUp2}
                      fallbackLabel="Second Runner-Up"
                      showVotes={Boolean(data.showVoteCounts)}
                      tier="bronze"
                    />
                  </motion.div>
                )}
              </div>

              {/* Remaining Final Rankings */}
              {restRankings.length > 0 && (
                <motion.section
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.8, delay: 0.85 }}
                  className="max-w-3xl mx-auto"
                >
                  <div className="gfd-hairline-divider mb-10" />
                  <h2 className="font-serif text-3xl text-ivory text-center mb-6">
                    Final Standings
                  </h2>
                  <div className="gfd-bezel">
                    <div className="gfd-bezel-inner divide-y divide-white/[0.06]">
                      {restRankings.map((item) => (
                        <div
                          key={item.contestant_id}
                          className="flex items-center gap-4 px-5 py-4"
                        >
                          <span className="font-serif text-2xl text-gold/80 w-9 text-center tabular-nums">
                            #{item.official_rank}
                          </span>
                          <div className="h-12 w-12 rounded-xl overflow-hidden bg-velvet shrink-0">
                            {item.photo_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.photo_url}
                                alt={item.name}
                                className="h-full w-full object-cover object-top"
                              />
                            ) : (
                              <div className="h-full w-full flex items-center justify-center font-serif text-lg text-gold/60">
                                {item.name.slice(0, 1)}
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-serif text-xl text-ivory truncate">{item.name}</p>
                            {item.award_label || item.subtitle ? (
                              <p className="text-xs text-stone truncate">
                                {item.award_label || item.subtitle}
                              </p>
                            ) : null}
                          </div>
                          {data.showVoteCounts && typeof item.votes === "number" && (
                            <span className="text-xs font-medium text-gold-light tabular-nums shrink-0">
                              {item.votes} {item.votes === 1 ? "vote" : "votes"}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </motion.section>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function PodiumCard({
  item,
  fallbackLabel,
  showVotes,
  tier,
}: {
  item: PublicResultItem;
  fallbackLabel: string;
  showVotes: boolean;
  tier: "gold" | "silver" | "bronze";
}) {
  const isGold = tier === "gold";
  const badgeColor = isGold
    ? "bg-gold text-obsidian"
    : tier === "silver"
      ? "bg-ivory/90 text-obsidian"
      : "bg-gold-deep/90 text-ivory";

  return (
    <div className={isGold ? "gfd-bezel-gold shadow-[0_24px_70px_rgba(212,175,106,0.18)]" : "gfd-bezel"}>
      <div className="gfd-bezel-inner overflow-hidden text-center">
        <div className={`relative w-full bg-velvet overflow-hidden ${isGold ? "aspect-[3/4]" : "aspect-[4/5]"}`}>
          {item.photo_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.photo_url}
              alt={item.name}
              className="h-full w-full object-cover object-top"
            />
          ) : (
            <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-b from-velvet to-obsidian text-gold/60">
              <span className="font-serif text-7xl">{item.name.slice(0, 1).toUpperCase()}</span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-obsidian via-obsidian/55 to-transparent" />
          <div className="absolute top-3.5 left-3.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] uppercase tracking-[0.2em] font-semibold ${badgeColor}`}
            >
              {isGold ? (
                <Crown className="h-3.5 w-3.5" strokeWidth={2} />
              ) : (
                <Award className="h-3.5 w-3.5" strokeWidth={1.8} />
              )}
              #{item.official_rank}
            </span>
          </div>
        </div>

        <div className="px-5 py-6 space-y-1.5">
          <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
            {item.award_label || fallbackLabel}
          </p>
          <h2 className={`font-serif text-ivory leading-tight ${isGold ? "text-3xl sm:text-4xl" : "text-2xl sm:text-3xl"}`}>
            {item.name}
          </h2>
          {item.subtitle && <p className="text-xs text-stone">{item.subtitle}</p>}
          {showVotes && typeof item.votes === "number" && (
            <p className="pt-2 text-xs font-medium text-gold-light tabular-nums">
              {item.votes} {item.votes === 1 ? "official vote" : "official votes"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
