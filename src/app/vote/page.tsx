"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Crown,
  Loader2,
  Lock,
  Sparkles,
  X,
} from "lucide-react";
import { useLiveVotingState } from "@/hooks/useLiveVotingState";
import { persistDeviceToken, persistReceiptLocally } from "@/lib/client-voter";
import { PublicHeader } from "@/components/PublicHeader";
import { CountdownClock } from "@/components/CountdownClock";
import { BrandButton } from "@/components/BrandButton";

export default function VotePage() {
  const {
    state,
    loading,
    remainingMs,
    deviceToken,
    fingerprint,
    localReceipt,
    refetch,
    markVotedLocally,
  } = useLiveVotingState();

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "info"; text: string } | null>(
    null
  );
  const [justSubmittedReceipt, setJustSubmittedReceipt] = useState<{
    receiptCode: string;
    submittedAt: string;
    voteCount: number;
  } | null>(null);

  const minVotes = state?.session.minVotes ?? 2;
  const maxVotes = state?.session.maxVotes ?? 3;
  const sessionStatus = state?.session.status || "draft";
  const resultsStatus = state?.session.resultsStatus || "hidden";
  const isVotingOpen = sessionStatus === "active" && remainingMs > 0;
  const hasVoted = Boolean(
    justSubmittedReceipt || state?.voter.hasVoted || localReceipt?.receiptCode
  );
  const activeReceiptCode =
    justSubmittedReceipt?.receiptCode ||
    state?.voter.receiptCode ||
    localReceipt?.receiptCode ||
    null;

  const contestants = state?.contestants || [];
  const selectedContestants = contestants.filter((c) => selectedIds.includes(c.id));
  const remainingVotes = Math.max(0, maxVotes - selectedIds.length);
  const canSubmit = selectedIds.length >= minVotes && selectedIds.length <= maxVotes && isVotingOpen;

  const toggleContestant = (id: string) => {
    setFeedback(null);
    if (!isVotingOpen || hasVoted) return;

    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= maxVotes) {
        setFeedback({
          type: "info",
          text: `You have used all ${maxVotes} votes. Deselect a contestant first to change your selection.`,
        });
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSubmitBallot = async () => {
    if (!state || submitting) return;
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contestantIds: selectedIds,
          deviceToken,
          fingerprint,
        }),
      });

      const data = (await res.json()) as {
        ok: boolean;
        code: string;
        message: string;
        receiptCode?: string;
        submittedAt?: string;
        voteCount?: number;
        deviceToken?: string;
      };

      if (data.deviceToken) {
        await persistDeviceToken(data.deviceToken);
      }

      if (!res.ok || !data.ok) {
        setConfirmOpen(false);
        if (data.code === "ALREADY_VOTED") {
          if (data.receiptCode) {
            await persistReceiptLocally(
              state.session.id,
              data.receiptCode,
              data.submittedAt || ""
            );
            markVotedLocally(data.receiptCode, data.submittedAt || "");
          }
          setFeedback({ type: "error", text: data.message });
          await refetch();
          return;
        }
        if (data.code === "VOTING_EXPIRED" || data.code === "VOTING_NOT_ACTIVE") {
          setFeedback({ type: "error", text: data.message });
          await refetch();
          return;
        }
        setFeedback({ type: "error", text: data.message || "Could not submit your ballot." });
        return;
      }

      const receipt = data.receiptCode || "";
      const submittedAt = data.submittedAt || new Date().toISOString();
      await persistReceiptLocally(state.session.id, receipt, submittedAt);
      setJustSubmittedReceipt({
        receiptCode: receipt,
        submittedAt,
        voteCount: data.voteCount ?? selectedIds.length,
      });
      markVotedLocally(receipt, submittedAt);
      setConfirmOpen(false);
      setSelectedIds([]);
    } catch {
      setConfirmOpen(false);
      setFeedback({
        type: "error",
        text: "Network connection interrupted. Please check your signal and try again.",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <PublicHeader
        brandName={state?.settings.brandName}
        logoUrl={state?.settings.logoUrl}
        isActive={isVotingOpen}
        remainingMs={remainingMs}
      />

      <main className="flex-1 w-full px-4 sm:px-6 pt-8 pb-44">
        <div className="mx-auto max-w-5xl">
          {loading ? (
            <div className="py-32 flex flex-col items-center gap-4 text-stone">
              <Loader2 className="h-6 w-6 animate-spin text-gold" strokeWidth={1.5} />
              <p className="text-xs uppercase tracking-[0.22em]">Loading live ballot...</p>
            </div>
          ) : !state?.configured ? (
            <StateNoticeCard
              icon={<AlertCircle className="h-6 w-6 text-amber-warn" strokeWidth={1.4} />}
              title="Backend Not Configured"
              message="Voting is unavailable until the database credentials are configured in your environment."
            />
          ) : justSubmittedReceipt ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="mx-auto max-w-lg py-10 sm:py-16"
            >
              <div className="gfd-bezel-gold">
                <div className="gfd-bezel-inner px-6 py-10 sm:px-10 text-center flex flex-col items-center gap-5">
                  <div className="h-14 w-14 rounded-full bg-emerald-live/12 ring-1 ring-emerald-live/40 flex items-center justify-center text-emerald-live">
                    <CheckCircle2 className="h-7 w-7" strokeWidth={1.4} />
                  </div>
                  <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium">
                    Votes Successfully Submitted
                  </p>
                  <h1 className="font-serif text-4xl text-ivory">Thank You for Voting</h1>
                  <p className="text-sm text-stone leading-relaxed max-w-sm">
                    Your {justSubmittedReceipt.voteCount} official votes have been securely
                    recorded. Unused votes are forfeited. Results will be announced once
                    approved by the host.
                  </p>

                  <div className="w-full rounded-2xl bg-white/[0.03] ring-1 ring-gold/25 px-5 py-4 mt-2">
                    <p className="text-[10px] uppercase tracking-[0.24em] text-stone">
                      Ballot Receipt Code
                    </p>
                    <p className="mt-1.5 font-mono text-xl sm:text-2xl tracking-[0.14em] text-gold-light">
                      {justSubmittedReceipt.receiptCode}
                    </p>
                  </div>

                  <BrandButton href="/results" variant="outline" fullWidth className="mt-2">
                    Go to Results Page
                  </BrandButton>
                </div>
              </div>
            </motion.div>
          ) : hasVoted ? (
            <StateNoticeCard
              icon={<CheckCircle2 className="h-6 w-6 text-emerald-live" strokeWidth={1.4} />}
              title="Ballot Already Submitted"
              message="A ballot has already been recorded from this browser or device for this session. Only one final ballot is allowed per attendee."
              receiptCode={activeReceiptCode}
              actionHref="/results"
              actionLabel={
                resultsStatus === "published" ? "View Official Results" : "Check Results Status"
              }
            />
          ) : resultsStatus === "published" ? (
            <StateNoticeCard
              icon={<Crown className="h-6 w-6 text-gold-light" strokeWidth={1.4} />}
              title="Official Results Published"
              message="Voting has concluded and the official winners of the Farewell Event & Fashion Show are now live."
              actionHref="/results"
              actionLabel="Reveal Winners"
              gold
            />
          ) : sessionStatus === "draft" ? (
            <StateNoticeCard
              icon={<Clock className="h-6 w-6 text-gold-light" strokeWidth={1.4} />}
              title="Voting Has Not Started Yet"
              message="Please keep this page open. The countdown timer and voting selections will activate automatically the moment voting begins."
            />
          ) : !isVotingOpen ? (
            <StateNoticeCard
              icon={<Lock className="h-6 w-6 text-amber-warn" strokeWidth={1.4} />}
              title={
                state.session.endsAt && remainingMs <= 0 && sessionStatus === "active"
                  ? "Voting Time Expired"
                  : "Voting Closed"
              }
              message="Voting has ended. Results will be announced shortly."
              actionHref="/results"
              actionLabel="Go to Results Page"
            />
          ) : (
            <>
              {/* Active Voting Header */}
              <div className="mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.28em] text-gold font-medium mb-2">
                    Live Audience Ballot
                  </p>
                  <h1 className="font-serif text-4xl sm:text-5xl text-ivory leading-tight">
                    Select Your Favorites
                  </h1>
                  <p className="mt-2 text-xs sm:text-sm text-stone max-w-lg">
                    Choose between{" "}
                    <strong className="text-ivory font-medium">{minVotes}</strong> and{" "}
                    <strong className="text-ivory font-medium">{maxVotes}</strong> different
                    contestants. One vote per contestant.
                  </p>
                </div>

                <div className="shrink-0">
                  <CountdownClock remainingMs={remainingMs} label="Voting Closes In" />
                </div>
              </div>

              {/* Vote Meter Bar */}
              <div className="gfd-bezel mb-6">
                <div className="gfd-bezel-inner px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-6">
                    <div>
                      <span className="block text-[9px] uppercase tracking-[0.22em] text-stone">
                        Selected
                      </span>
                      <span className="font-serif text-2xl sm:text-3xl text-gold-light tabular-nums">
                        {selectedIds.length}
                        <span className="text-base text-stone"> / {maxVotes}</span>
                      </span>
                    </div>
                    <div className="h-8 w-px bg-white/10" />
                    <div>
                      <span className="block text-[9px] uppercase tracking-[0.22em] text-stone">
                        Remaining
                      </span>
                      <span className="font-serif text-2xl sm:text-3xl text-ivory tabular-nums">
                        {remainingVotes}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {Array.from({ length: maxVotes }).map((_, idx) => {
                      const filled = idx < selectedIds.length;
                      return (
                        <div
                          key={idx}
                          className={`h-2.5 w-10 rounded-full transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                            filled
                              ? "bg-gradient-to-r from-gold-light to-gold shadow-[0_0_12px_rgba(212,175,106,0.45)]"
                              : "bg-white/10"
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Inline feedback */}
              <AnimatePresence>
                {feedback && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className={`mb-6 rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-center gap-2.5 ring-1 ${
                      feedback.type === "error"
                        ? "bg-rose-alert/10 text-rose-alert ring-rose-alert/35"
                        : "bg-gold/10 text-gold-light ring-gold/35"
                    }`}
                  >
                    <AlertCircle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                    <span>{feedback.text}</span>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Contestants Grid */}
              {contestants.length === 0 ? (
                <StateNoticeCard
                  icon={<Sparkles className="h-6 w-6 text-gold" strokeWidth={1.4} />}
                  title="No Contestants Available"
                  message="The event administrator has not added active contestants yet."
                />
              ) : (
                <div className="grid grid-cols-1 min-[440px]:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                  {contestants.map((c, idx) => {
                    const isSelected = selectedIds.includes(c.id);
                    const isFull = selectedIds.length >= maxVotes && !isSelected;

                    return (
                      <motion.button
                        key={c.id}
                        type="button"
                        initial={{ opacity: 0, y: 18 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ duration: 0.55, delay: Math.min(idx * 0.04, 0.24) }}
                        onClick={() => toggleContestant(c.id)}
                        aria-pressed={isSelected}
                        className={`text-left w-full focus:outline-none transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.985] cursor-pointer ${
                          isSelected ? "gfd-bezel-gold" : "gfd-bezel"
                        } ${isFull ? "opacity-65" : ""}`}
                      >
                        <div className="gfd-bezel-inner overflow-hidden h-full flex flex-col">
                          <div className="relative aspect-[3/4] w-full bg-velvet overflow-hidden">
                            {c.photo_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={c.photo_url}
                                alt={c.name}
                                className={`h-full w-full object-cover object-top transition-transform duration-700 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                                  isSelected ? "scale-[1.03]" : "scale-100"
                                }`}
                              />
                            ) : (
                              <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-b from-velvet to-obsidian text-gold/55">
                                <span className="font-serif text-6xl">
                                  {c.name.slice(0, 1).toUpperCase()}
                                </span>
                                <span className="mt-2 text-[10px] uppercase tracking-[0.22em] text-stone-dim">
                                  Runway Entry
                                </span>
                              </div>
                            )}

                            {/* Selection badge overlay */}
                            <div className="absolute top-3 right-3">
                              <span
                                className={`h-9 w-9 rounded-full flex items-center justify-center transition-all duration-400 ${
                                  isSelected
                                    ? "bg-gold text-obsidian shadow-[0_6px_18px_rgba(212,175,106,0.5)] scale-100"
                                    : "bg-obsidian/70 backdrop-blur-md text-ivory/75 ring-1 ring-white/25"
                                }`}
                              >
                                {isSelected ? (
                                  <Check className="h-4.5 w-4.5" strokeWidth={2.2} />
                                ) : (
                                  <span className="text-[11px] font-serif">
                                    {idx + 1}
                                  </span>
                                )}
                              </span>
                            </div>
                          </div>

                          <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                            <div>
                              <h2 className="font-serif text-2xl text-ivory leading-tight">
                                {c.name}
                              </h2>
                              {c.subtitle && (
                                <p className="mt-1 text-xs text-stone">{c.subtitle}</p>
                              )}
                            </div>

                            <div
                              className={`w-full rounded-full py-2.5 px-4 text-center text-[11px] uppercase tracking-[0.2em] font-semibold transition-all duration-400 ${
                                isSelected
                                  ? "bg-gold text-obsidian"
                                  : "bg-white/[0.05] text-ivory ring-1 ring-white/12"
                              }`}
                            >
                              {isSelected ? "Selected (1 Vote)" : "Select Contestant"}
                            </div>
                          </div>
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Sticky Bottom Ballot Tray (only during active voting & before ballot submitted) */}
      {isVotingOpen && !hasVoted && contestants.length > 0 && (
        <div className="fixed bottom-0 inset-x-0 z-30 px-3 sm:px-6 pb-safe pointer-events-none">
          <div className="mx-auto max-w-2xl pointer-events-auto rounded-[2rem] bg-obsidian/90 backdrop-blur-2xl ring-1 ring-gold/35 p-3 sm:p-4 shadow-[0_-10px_40px_rgba(0,0,0,0.75)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="px-2">
              <p className="text-xs sm:text-sm font-medium text-ivory">
                {selectedIds.length === 0
                  ? `Select at least ${minVotes} contestants`
                  : selectedIds.length < minVotes
                    ? `Select ${minVotes - selectedIds.length} more contestant to submit`
                    : `${selectedIds.length} of ${maxVotes} votes selected · Ready to submit`}
              </p>
              <p className="text-[11px] text-stone">
                {remainingVotes > 0
                  ? `${remainingVotes} vote${remainingVotes > 1 ? "s" : ""} remaining (unused votes are forfeited)`
                  : "All votes allocated"}
              </p>
            </div>
            <BrandButton
              onClick={() => setConfirmOpen(true)}
              disabled={!canSubmit}
              className="shrink-0 w-full sm:w-auto"
            >
              Review Ballot
            </BrandButton>
          </div>
        </div>
      )}

      {/* Confirmation Review Modal */}
      <AnimatePresence>
        {confirmOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-ballot-title"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 20, scale: 0.97 }}
              transition={{ duration: 0.4, ease: [0.32, 0.72, 0, 1] }}
              className="gfd-bezel-gold w-full max-w-md"
            >
              <div className="gfd-bezel-inner p-6 sm:p-7">
                <div className="flex items-start justify-between gap-4 mb-5">
                  <div>
                    <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
                      Final Confirmation
                    </p>
                    <h2
                      id="confirm-ballot-title"
                      className="font-serif text-3xl text-ivory mt-1"
                    >
                      Confirm Your Ballot
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    disabled={submitting}
                    className="h-9 w-9 rounded-full bg-white/[0.05] text-stone hover:text-ivory flex items-center justify-center cursor-pointer"
                    aria-label="Close confirmation dialog"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-2.5 mb-5">
                  {selectedContestants.map((c, idx) => (
                    <div
                      key={c.id}
                      className="flex items-center gap-3.5 rounded-2xl bg-white/[0.03] ring-1 ring-white/10 p-2.5"
                    >
                      <div className="h-12 w-12 rounded-xl overflow-hidden bg-velvet shrink-0">
                        {c.photo_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={c.photo_url}
                            alt={c.name}
                            className="h-full w-full object-cover object-top"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center font-serif text-xl text-gold/70">
                            {c.name.slice(0, 1)}
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="font-serif text-xl text-ivory truncate">{c.name}</p>
                        {c.subtitle && (
                          <p className="text-[11px] text-stone truncate">{c.subtitle}</p>
                        )}
                      </div>
                      <span className="text-[10px] uppercase tracking-[0.2em] text-gold pr-2 tabular-nums">
                        #{idx + 1}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl bg-amber-warn/[0.08] ring-1 ring-amber-warn/25 px-4 py-3 text-xs text-amber-warn/95 leading-relaxed mb-6">
                  Once submitted, your ballot is <strong>final</strong> and cannot be
                  changed or resubmitted.
                  {remainingVotes > 0 &&
                    ` Your ${remainingVotes} unused vote${remainingVotes > 1 ? "s" : ""} will be forfeited.`}
                </div>

                <div className="flex flex-col gap-2.5">
                  <BrandButton
                    onClick={handleSubmitBallot}
                    disabled={submitting}
                    fullWidth
                  >
                    {submitting ? "Submitting Votes..." : "Submit Final Ballot"}
                  </BrandButton>
                  <button
                    type="button"
                    onClick={() => setConfirmOpen(false)}
                    disabled={submitting}
                    className="w-full py-2.5 rounded-full text-xs uppercase tracking-[0.2em] text-stone hover:text-ivory transition-colors cursor-pointer"
                  >
                    Go Back &amp; Edit
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StateNoticeCard({
  icon,
  title,
  message,
  receiptCode,
  actionHref,
  actionLabel,
  gold = false,
}: {
  icon: React.ReactNode;
  title: string;
  message: string;
  receiptCode?: string | null;
  actionHref?: string;
  actionLabel?: string;
  gold?: boolean;
}) {
  return (
    <div className="mx-auto max-w-lg py-12 sm:py-20">
      <div className={gold ? "gfd-bezel-gold" : "gfd-bezel"}>
        <div className="gfd-bezel-inner px-6 py-10 sm:px-9 text-center flex flex-col items-center gap-5">
          <div className="h-14 w-14 rounded-full bg-white/[0.04] ring-1 ring-white/12 flex items-center justify-center">
            {icon}
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl text-ivory">{title}</h1>
          <p className="text-xs sm:text-sm text-stone leading-relaxed max-w-sm">
            {message}
          </p>
          {receiptCode && (
            <div className="w-full rounded-2xl bg-white/[0.03] ring-1 ring-gold/25 px-4 py-3">
              <p className="text-[10px] uppercase tracking-[0.22em] text-stone">
                Your Receipt Code
              </p>
              <p className="mt-1 font-mono text-lg text-gold-light tracking-widest">
                {receiptCode}
              </p>
            </div>
          )}
          {actionHref && actionLabel && (
            <BrandButton href={actionHref} variant={gold ? "gold" : "outline"} fullWidth>
              {actionLabel}
            </BrandButton>
          )}
        </div>
      </div>
    </div>
  );
}
