"use client";

import type { ResultsStatus, SessionStatus } from "@/lib/types";

interface StatusPillProps {
  status: SessionStatus;
  resultsStatus?: ResultsStatus;
}

export function StatusPill({ status, resultsStatus }: StatusPillProps) {
  let label = "Awaiting Start";
  let classes = "bg-white/[0.04] text-ivory/85 ring-white/15";
  let dot = "bg-stone";

  if (resultsStatus === "published") {
    label = "Official Results Published";
    classes = "bg-gold/15 text-gold-light ring-gold/45";
    dot = "bg-gold";
  } else if (status === "active") {
    label = "Voting Live Now";
    classes = "bg-emerald-live/10 text-emerald-live ring-emerald-live/35";
    dot = "bg-emerald-live animate-pulse";
  } else if (status === "closed" || status === "stopped") {
    label = "Voting Closed";
    classes = "bg-amber-warn/10 text-amber-warn ring-amber-warn/35";
    dot = "bg-amber-warn";
  } else if (status === "draft") {
    label = "Voting Opens Soon";
    classes = "bg-gold/10 text-gold-light/90 ring-gold/25";
    dot = "bg-gold/70";
  }

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[10px] sm:text-[11px] uppercase tracking-[0.2em] font-medium ring-1 ${classes}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}
