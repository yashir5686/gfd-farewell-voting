"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "./BrandLogo";
import { CountdownClock } from "./CountdownClock";

interface PublicHeaderProps {
  brandName?: string;
  logoUrl?: string | null;
  isActive?: boolean;
  remainingMs?: number;
}

export function PublicHeader({
  brandName = "Ghori Fashion Designer",
  logoUrl,
  isActive = false,
  remainingMs = 0,
}: PublicHeaderProps) {
  const pathname = usePathname();

  const navLinks = [
    { href: "/", label: "Event" },
    { href: "/vote", label: "Vote" },
    { href: "/results", label: "Results" },
  ];

  return (
    <header className="sticky top-0 z-30 w-full px-3 sm:px-6 pt-3 sm:pt-4 pointer-events-none">
      <div className="mx-auto max-w-5xl pointer-events-auto flex items-center justify-between gap-2 sm:gap-3 rounded-full bg-obsidian/75 backdrop-blur-2xl ring-1 ring-white/10 px-2.5 sm:px-5 py-2 shadow-[0_12px_40px_rgba(0,0,0,0.55)]">
        <Link href="/" className="shrink-0 focus:outline-none">
          <BrandLogo
            logoUrl={logoUrl}
            brandName={brandName}
            size="sm"
            showWordmark={false}
          />
        </Link>

        <nav className="flex items-center gap-0.5 sm:gap-2" aria-label="Main navigation">
          {navLinks.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded-full px-2.5 sm:px-3.5 py-1.5 text-[10px] sm:text-[11px] uppercase tracking-[0.14em] sm:tracking-[0.18em] font-medium transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  active
                    ? "bg-gold/18 text-gold-light ring-1 ring-gold/40"
                    : "text-ivory/70 hover:text-ivory hover:bg-white/[0.05]"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {isActive && remainingMs > 0 ? (
            <CountdownClock remainingMs={remainingMs} compact label="Voting ends in" />
          ) : (
            <Link
              href="/admin"
              className="hidden sm:inline-flex rounded-full px-3 py-1.5 text-[10px] uppercase tracking-[0.2em] text-stone hover:text-gold-light transition-colors duration-300"
            >
              Admin
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
