"use client";

import { useState } from "react";

interface BrandLogoProps {
  logoUrl?: string | null;
  brandName?: string;
  size?: "sm" | "md" | "lg";
  showWordmark?: boolean;
}

export function BrandLogo({
  logoUrl,
  brandName = "Ghori Fashion Designer",
  size = "md",
  showWordmark = true,
}: BrandLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const dims =
    size === "lg"
      ? "h-16 w-16"
      : size === "sm"
        ? "h-9 w-9"
        : "h-11 w-11";

  const showImg = Boolean(logoUrl) && !imgFailed;

  return (
    <div className="inline-flex items-center gap-3.5 select-none">
      <div
        className={`${dims} shrink-0 relative flex items-center justify-center rounded-full ring-1 ring-gold/40 bg-atelier/90 p-1 overflow-hidden shadow-[inset_0_1px_1px_rgba(237,214,164,0.22)]`}
      >
        {showImg ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={logoUrl!}
            alt={`${brandName} logo`}
            className="h-full w-full object-contain rounded-full"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <svg
            viewBox="0 0 64 64"
            fill="none"
            className="h-full w-full"
            role="img"
            aria-label={`${brandName} monogram`}
          >
            <circle cx="32" cy="32" r="28" stroke="#D4AF6A" strokeOpacity="0.45" strokeWidth="1" />
            <path
              d="M32 8L54 32L32 56L10 32L32 8Z"
              stroke="#D4AF6A"
              strokeOpacity="0.7"
              strokeWidth="1"
            />
            <text
              x="32"
              y="36"
              textAnchor="middle"
              fill="#EDD6A4"
              fontFamily="Georgia, serif"
              fontSize="14"
              fontWeight="600"
              letterSpacing="2"
            >
              GFD
            </text>
          </svg>
        )}
      </div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span
            className={`font-serif font-semibold tracking-[0.06em] text-ivory ${
              size === "lg" ? "text-xl sm:text-2xl" : size === "sm" ? "text-sm" : "text-base sm:text-lg"
            }`}
          >
            {brandName}
          </span>
          <span className="mt-1 text-[9px] sm:text-[10px] uppercase tracking-[0.26em] text-gold/85 font-medium">
            Atelier &amp; Couture
          </span>
        </div>
      )}
    </div>
  );
}
