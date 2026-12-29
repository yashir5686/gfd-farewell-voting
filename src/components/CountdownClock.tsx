"use client";

export function formatCountdown(ms: number): {
  hours: string;
  minutes: string;
  seconds: string;
  display: string;
  isUrgent: boolean;
} {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.ceil(safeMs / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, "0");
  const display = h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;

  return {
    hours: pad(h),
    minutes: pad(m),
    seconds: pad(s),
    display,
    isUrgent: totalSeconds > 0 && totalSeconds <= 45,
  };
}

interface CountdownClockProps {
  remainingMs: number;
  label?: string;
  compact?: boolean;
}

export function CountdownClock({
  remainingMs,
  label = "Time Remaining",
  compact = false,
}: CountdownClockProps) {
  const { minutes, seconds, hours, display, isUrgent } = formatCountdown(remainingMs);
  const showHours = hours !== "00";

  if (compact) {
    return (
      <div
        className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 ring-1 tabular-nums text-sm font-medium tracking-[0.06em] transition-colors duration-500 ${
          isUrgent
            ? "bg-rose-alert/10 text-rose-alert ring-rose-alert/40"
            : "bg-gold/10 text-gold-light ring-gold/35"
        }`}
        aria-live="polite"
        aria-label={`${label}: ${display}`}
      >
        <span
          className={`h-1.5 w-1.5 rounded-full ${
            isUrgent ? "bg-rose-alert animate-pulse" : "bg-gold animate-pulse"
          }`}
        />
        <span>{display}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center">
      <span className="text-[10px] uppercase tracking-[0.26em] text-stone mb-3">
        {label}
      </span>
      <div
        className={`inline-flex items-center gap-2 sm:gap-3 font-serif tabular-nums leading-none transition-colors duration-500 ${
          isUrgent ? "text-rose-alert" : "text-gold-light"
        }`}
        aria-live="polite"
        aria-label={`${label}: ${display}`}
      >
        {showHours && (
          <>
            <TimeSegment value={hours} unit="HR" isUrgent={isUrgent} />
            <span className="text-3xl sm:text-5xl opacity-50 -mt-4">:</span>
          </>
        )}
        <TimeSegment value={minutes} unit="MIN" isUrgent={isUrgent} />
        <span className="text-3xl sm:text-5xl opacity-50 -mt-4">:</span>
        <TimeSegment value={seconds} unit="SEC" isUrgent={isUrgent} />
      </div>
    </div>
  );
}

function TimeSegment({
  value,
  unit,
  isUrgent,
}: {
  value: string;
  unit: string;
  isUrgent: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl px-4 py-3 sm:px-5 sm:py-3.5 min-w-[72px] sm:min-w-[88px] ring-1 ${
        isUrgent
          ? "bg-rose-alert/[0.06] ring-rose-alert/30"
          : "bg-white/[0.03] ring-gold/25"
      }`}
    >
      <span className="text-4xl sm:text-6xl font-semibold tracking-tight">{value}</span>
      <span className="mt-1 font-sans text-[9px] uppercase tracking-[0.22em] text-stone">
        {unit}
      </span>
    </div>
  );
}
