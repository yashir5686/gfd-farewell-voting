"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Clock,
  Crown,
  Lock,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useLiveVotingState } from "@/hooks/useLiveVotingState";
import { PublicHeader } from "@/components/PublicHeader";
import { BrandLogo } from "@/components/BrandLogo";
import { StatusPill } from "@/components/StatusPill";
import { CountdownClock } from "@/components/CountdownClock";
import { BrandButton } from "@/components/BrandButton";

export default function LandingPage() {
  const { state, loading, remainingMs, localReceipt } = useLiveVotingState();

  const brandName = state?.settings.brandName || "Ghori Fashion Designer";
  const eventTitle = state?.settings.eventTitle || "Farewell Event & Fashion Show";
  const welcomeMessage =
    state?.settings.welcomeMessage ||
    "Welcome to an evening of couture, craft, and celebration. Cast your official audience vote for the standout designs of our Farewell Showcase.";
  const logoUrl = state?.settings.logoUrl || null;
  const sessionStatus = state?.session.status || "draft";
  const resultsStatus = state?.session.resultsStatus || "hidden";
  const hasVoted = Boolean(state?.voter.hasVoted || localReceipt?.receiptCode);
  const isVotingOpen = sessionStatus === "active" && remainingMs > 0;
  const minVotes = state?.session.minVotes ?? 2;
  const maxVotes = state?.session.maxVotes ?? 3;
  const durationMinutes = Math.max(1, Math.round((state?.session.durationSeconds ?? 300) / 60));

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <PublicHeader
        brandName={brandName}
        logoUrl={logoUrl}
        isActive={isVotingOpen}
        remainingMs={remainingMs}
      />

      <main className="flex-1 w-full px-4 sm:px-6 pb-20">
        {/* Hero Section */}
        <section className="mx-auto max-w-4xl pt-8 sm:pt-12 pb-14 sm:pb-20 text-center flex flex-col items-center">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7 }}
            className="mb-6"
          >
            <BrandLogo logoUrl={logoUrl} brandName={brandName} size="lg" showWordmark />
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.75, delay: 0.08 }}
            className="mb-4"
          >
            <StatusPill status={sessionStatus} resultsStatus={resultsStatus} />
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.8, delay: 0.14 }}
            className="text-[11px] uppercase tracking-[0.34em] text-gold font-medium mb-3"
          >
            Official Audience Ballot
          </motion.p>

          <motion.h1
            initial={{ opacity: 0, y: 22 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.18 }}
            className="font-serif text-[2.65rem] sm:text-6xl lg:text-[4.85rem] font-medium leading-[1.0] tracking-[-0.015em] text-ivory max-w-3xl"
          >
            <span className="gfd-gold-text italic font-normal">{eventTitle}</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.28 }}
            className="mt-5 max-w-xl text-sm sm:text-base leading-relaxed text-stone font-light"
          >
            {welcomeMessage}
          </motion.p>

          {/* Live Status & Primary Action Bezel */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.85, delay: 0.36 }}
            className="mt-8 w-full max-w-lg"
          >
            <div className={isVotingOpen || resultsStatus === "published" ? "gfd-bezel-gold" : "gfd-bezel"}>
              <div className="gfd-bezel-inner px-6 py-7 sm:px-8 sm:py-8 flex flex-col items-center gap-6">
                {!loading && state && !state.configured ? (
                  <div className="text-center space-y-2">
                    <p className="text-sm font-medium text-amber-warn">
                      Backend Setup Required
                    </p>
                    <p className="text-xs text-stone leading-relaxed">
                      Connect your Supabase database credentials in{" "}
                      <code className="font-mono text-gold-light">.env.local</code> to activate live voting.
                    </p>
                    <Link
                      href="/admin"
                      className="inline-block mt-2 text-xs uppercase tracking-[0.18em] text-gold underline underline-offset-4"
                    >
                      Open Setup &amp; Admin
                    </Link>
                  </div>
                ) : resultsStatus === "published" ? (
                  <>
                    <div className="h-12 w-12 rounded-full bg-gold/15 ring-1 ring-gold/40 flex items-center justify-center text-gold-light">
                      <Crown className="h-5 w-5" strokeWidth={1.4} />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-serif text-3xl text-ivory">
                        Winners Have Been Announced
                      </h2>
                      <p className="text-xs sm:text-sm text-stone">
                        View the official GFD Farewell Fashion Show winners and final rankings.
                      </p>
                    </div>
                    <BrandButton href="/results" fullWidth>
                      View Official Results
                    </BrandButton>
                  </>
                ) : isVotingOpen ? (
                  <>
                    <CountdownClock remainingMs={remainingMs} label="Voting Closes In" />
                    {hasVoted ? (
                      <div className="w-full rounded-2xl bg-emerald-live/[0.07] ring-1 ring-emerald-live/30 px-4 py-3.5 text-center">
                        <div className="inline-flex items-center gap-2 text-emerald-live text-xs uppercase tracking-[0.18em] font-medium">
                          <CheckCircle2 className="h-4 w-4" strokeWidth={1.5} />
                          Ballot Recorded
                        </div>
                        {(state?.voter.receiptCode || localReceipt?.receiptCode) && (
                          <p className="mt-1.5 font-mono text-xs text-ivory/90 tracking-widest">
                            Receipt: {state?.voter.receiptCode || localReceipt?.receiptCode}
                          </p>
                        )}
                      </div>
                    ) : (
                      <BrandButton href="/vote" fullWidth>
                        Start Voting
                      </BrandButton>
                    )}
                    <p className="text-[11px] text-stone/85">
                      Synchronized live across all attendee devices
                    </p>
                  </>
                ) : sessionStatus === "closed" || sessionStatus === "stopped" ? (
                  <>
                    <div className="h-11 w-11 rounded-full bg-amber-warn/10 ring-1 ring-amber-warn/30 flex items-center justify-center text-amber-warn">
                      <Lock className="h-5 w-5" strokeWidth={1.4} />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-serif text-3xl text-ivory">Voting Closed</h2>
                      <p className="text-xs sm:text-sm text-stone">
                        Voting has ended. Results will be announced shortly.
                      </p>
                    </div>
                    <BrandButton href="/results" variant="outline" fullWidth>
                      Check Results Status
                    </BrandButton>
                  </>
                ) : (
                  <>
                    <div className="h-11 w-11 rounded-full bg-gold/10 ring-1 ring-gold/30 flex items-center justify-center text-gold-light">
                      <Clock className="h-5 w-5" strokeWidth={1.4} />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-serif text-3xl text-ivory">
                        Voting Has Not Started Yet
                      </h2>
                      <p className="text-xs sm:text-sm text-stone">
                        Stay on this page. As soon as the host opens voting, the{" "}
                        {durationMinutes}-minute countdown will start automatically.
                      </p>
                    </div>
                    <BrandButton href="/vote" variant="outline" fullWidth>
                      Preview Ballot Page
                    </BrandButton>
                  </>
                )}
              </div>
            </div>
          </motion.div>
        </section>

        <div className="mx-auto max-w-4xl gfd-hairline-divider" />

        {/* Voting Instructions */}
        <section className="mx-auto max-w-5xl py-20 sm:py-24">
          <div className="text-center mb-14">
            <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium mb-3">
              How It Works
            </p>
            <h2 className="font-serif text-3xl sm:text-5xl text-ivory font-medium">
              Ballot Guidelines
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 sm:gap-6">
            {[
              {
                icon: Sparkles,
                step: "01",
                title: `Select ${minVotes} to ${maxVotes} Designs`,
                body: `Each attendee receives exactly ${maxVotes} votes. Cast at least ${minVotes} votes to submit your ballot.`,
              },
              {
                icon: Users,
                step: "02",
                title: "One Vote Per Contestant",
                body: "Spread your votes across different contestants. Duplicate votes for the same contestant are not allowed.",
              },
              {
                icon: ShieldCheck,
                step: "03",
                title: "Final Within The Window",
                body: `Once submitted, your ballot is locked and unused votes are forfeited. Voting closes after ${durationMinutes} minutes.`,
              },
            ].map((item, idx) => (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.7, delay: idx * 0.08 }}
                className="gfd-bezel"
              >
                <div className="gfd-bezel-inner h-full p-6 sm:p-7 flex flex-col gap-5">
                  <div className="flex items-center justify-between">
                    <div className="h-10 w-10 rounded-full bg-gold/10 ring-1 ring-gold/30 flex items-center justify-center text-gold-light">
                      <item.icon className="h-4.5 w-4.5" strokeWidth={1.35} />
                    </div>
                    <span className="font-serif text-xl text-gold/55 tabular-nums">
                      {item.step}
                    </span>
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-serif text-2xl text-ivory">{item.title}</h3>
                    <p className="text-xs sm:text-sm leading-relaxed text-stone">
                      {item.body}
                    </p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </section>

        {/* Subtle Contestant Lineup Preview (only real DB contestants, never mock!) */}
        {state && state.contestants.length > 0 && (
          <>
            <div className="mx-auto max-w-4xl gfd-hairline-divider" />
            <section className="mx-auto max-w-5xl py-20 sm:py-24">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-12">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium mb-2">
                    Tonight&apos;s Showcase
                  </p>
                  <h2 className="font-serif text-3xl sm:text-5xl text-ivory font-medium">
                    Featured Contestants
                  </h2>
                </div>
                <span className="text-xs uppercase tracking-[0.2em] text-stone tabular-nums">
                  {state.contestants.length} Runway Entries
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-5">
                {state.contestants.map((c, idx) => (
                  <motion.div
                    key={c.id}
                    initial={{ opacity: 0, y: 18 }}
                    whileInView={{ opacity: 1, y: 0 }}
                    viewport={{ once: true, amount: 0.15 }}
                    transition={{ duration: 0.65, delay: Math.min(idx * 0.04, 0.25) }}
                    className="gfd-bezel"
                  >
                    <div className="gfd-bezel-inner overflow-hidden h-full flex flex-col">
                      <div className="aspect-[3/4] w-full bg-velvet overflow-hidden relative">
                        {c.photo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.photo_url}
                            alt={c.name}
                            className="h-full w-full object-cover object-top"
                            loading="lazy"
                          />
                        ) : (
                          <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-b from-velvet to-obsidian text-gold/55">
                            <span className="font-serif text-4xl">
                              {c.name.slice(0, 1).toUpperCase()}
                            </span>
                            <span className="mt-2 text-[9px] uppercase tracking-[0.22em] text-stone-dim">
                              GFD Entry
                            </span>
                          </div>
                        )}
                      </div>
                      <div className="p-3.5 sm:p-4">
                        <p className="font-serif text-lg sm:text-xl text-ivory leading-tight truncate">
                          {c.name}
                        </p>
                        {c.subtitle && (
                          <p className="mt-1 text-[11px] text-stone truncate">
                            {c.subtitle}
                          </p>
                        )}
                      </div>
                    </div>
                  </motion.div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-white/[0.06] py-8 px-4 text-center">
        <p className="text-[11px] uppercase tracking-[0.24em] text-stone-dim">
          {brandName} &middot; {eventTitle}
        </p>
      </footer>
    </div>
  );
}
