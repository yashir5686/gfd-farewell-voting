"use client";

import { useState } from "react";

interface ContestantImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fallbackText?: string;
  fallbackLabel?: string;
  fallbackSizeClass?: string;
  loading?: "lazy" | "eager";
}

export function ContestantImage({
  src,
  alt,
  className = "h-full w-full object-cover object-top",
  fallbackText,
  fallbackLabel,
  fallbackSizeClass = "text-4xl",
  loading = "lazy",
}: ContestantImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const cleanSrc = src?.trim() || "";
  const canShow = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  if (canShow) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={cleanSrc}
        alt={alt}
        className={className}
        loading={loading}
        referrerPolicy="no-referrer"
        onError={() => setFailedSrc(cleanSrc)}
      />
    );
  }

  const initial = (fallbackText || alt || "G").trim().slice(0, 1).toUpperCase();

  return (
    <div className="h-full w-full flex flex-col items-center justify-center bg-gradient-to-b from-velvet to-obsidian text-gold/55 select-none">
      <span className={`font-serif ${fallbackSizeClass}`}>{initial}</span>
      {fallbackLabel && (
        <span className="mt-2 text-[9px] uppercase tracking-[0.22em] text-stone-dim">
          {fallbackLabel}
        </span>
      )}
    </div>
  );
}
