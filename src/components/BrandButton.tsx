"use client";

import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

interface BrandButtonProps {
  children: React.ReactNode;
  href?: string;
  onClick?: () => void;
  disabled?: boolean;
  variant?: "gold" | "outline" | "dark";
  type?: "button" | "submit";
  fullWidth?: boolean;
  className?: string;
}

export function BrandButton({
  children,
  href,
  onClick,
  disabled = false,
  variant = "gold",
  type = "button",
  fullWidth = false,
  className = "",
}: BrandButtonProps) {
  const base =
    "group inline-flex items-center justify-between gap-4 rounded-full px-6 py-2.5 pl-7 text-xs sm:text-sm font-semibold uppercase tracking-[0.16em] transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none cursor-pointer";

  const styles =
    variant === "gold"
      ? "bg-gradient-to-r from-gold-light via-gold to-gold-deep text-obsidian shadow-[0_10px_32px_rgba(212,175,106,0.22)] hover:brightness-105"
      : variant === "outline"
        ? "bg-white/[0.03] text-ivory ring-1 ring-gold/40 hover:bg-gold/10 hover:ring-gold/70"
        : "bg-velvet text-ivory ring-1 ring-white/12 hover:bg-white/[0.08]";

  const iconBg =
    variant === "gold"
      ? "bg-obsidian/15 text-obsidian"
      : "bg-gold/15 text-gold-light";

  const inner = (
    <>
      <span className="truncate">{children}</span>
      <span
        className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:scale-105 ${iconBg}`}
        aria-hidden="true"
      >
        <ArrowUpRight className="h-4 w-4" strokeWidth={1.6} />
      </span>
    </>
  );

  const widthClass = fullWidth ? "w-full" : "w-auto max-w-full";

  if (href && !disabled) {
    return (
      <Link href={href} className={`${base} ${styles} ${widthClass} ${className}`}>
        {inner}
      </Link>
    );
  }

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`${base} ${styles} ${widthClass} ${className}`}
    >
      {inner}
    </button>
  );
}
