"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Award,
  ExternalLink,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  QrCode,
  Timer,
  Users,
} from "lucide-react";
import type {
  ActualVoteTotal,
  AdminOverviewStats,
  AdminUser,
  EventSettings,
  VotingSession,
} from "@/lib/types";
import { BrandLogo } from "@/components/BrandLogo";
import { AdminOverviewTab } from "./AdminOverviewTab";
import { AdminContestantsTab } from "./AdminContestantsTab";
import { AdminVotingTab } from "./AdminVotingTab";
import { AdminResultsTab } from "./AdminResultsTab";
import { AdminAuditTab } from "./AdminAuditTab";
import { AdminBrandQrTab } from "./AdminBrandQrTab";

type TabId = "overview" | "contestants" | "voting" | "results" | "audit" | "qr";

interface OverviewPayload {
  mode: "supabase" | "local_pg";
  admin: AdminUser;
  serverNow: string;
  serverNowMs: number;
  publicUrl: string;
  settings: EventSettings;
  session: VotingSession & { remainingMs: number };
  stats: AdminOverviewStats;
  actualTotals: ActualVoteTotal[];
}

export function AdminDashboardClient({ initialAdmin }: { initialAdmin: AdminUser }) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("overview");
  const [overview, setOverview] = useState<OverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [remainingMs, setRemainingMs] = useState(0);

  const offsetRef = useRef(0);
  const endsAtRef = useRef<number | null>(null);
  const statusRef = useRef<string>("draft");

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/overview", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/admin/login");
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as OverviewPayload;
      offsetRef.current = data.serverNowMs - Date.now();
      endsAtRef.current = data.session.ends_at ? new Date(data.session.ends_at).getTime() : null;
      statusRef.current = data.session.status;
      setRemainingMs(
        data.session.status === "active" && endsAtRef.current !== null
          ? Math.max(0, endsAtRef.current - (Date.now() + offsetRef.current))
          : 0
      );
      setOverview(data);
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    void fetchOverview();
    const interval = window.setInterval(() => void fetchOverview(), 3500);
    return () => window.clearInterval(interval);
  }, [fetchOverview]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      if (statusRef.current !== "active" || endsAtRef.current === null) {
        setRemainingMs(0);
        return;
      }
      const next = Math.max(0, endsAtRef.current - (Date.now() + offsetRef.current));
      setRemainingMs(next);
      if (next <= 0) {
        void fetchOverview();
      }
    }, 250);
    return () => window.clearInterval(tick);
  }, [fetchOverview]);

  const handleLogout = async () => {
    await fetch("/api/admin/auth/logout", { method: "POST" });
    router.push("/admin/login");
    router.refresh();
  };

  const navItems: { id: TabId; label: string; icon: typeof LayoutDashboard }[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "contestants", label: "Contestants", icon: Users },
    { id: "voting", label: "Voting Control", icon: Timer },
    { id: "results", label: "Results", icon: Award },
    { id: "audit", label: "Audit Log", icon: History },
    { id: "qr", label: "Brand & QR", icon: QrCode },
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-72 shrink-0 flex-col border-r border-white/[0.07] bg-obsidian/80 p-6 sticky top-0 h-[100dvh]">
        <div className="mb-8">
          <BrandLogo
            logoUrl={overview?.settings.logo_url}
            brandName={overview?.settings.brand_name || "Ghori Fashion Designer"}
            size="sm"
            showWordmark
          />
        </div>

        <nav className="flex-1 space-y-1.5" aria-label="Admin sections">
          {navItems.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full flex items-center gap-3 rounded-2xl px-4 py-3 text-xs uppercase tracking-[0.18em] font-medium transition-all duration-300 cursor-pointer ${
                  active
                    ? "bg-gold/15 text-gold-light ring-1 ring-gold/40"
                    : "text-stone hover:text-ivory hover:bg-white/[0.04]"
                }`}
              >
                <item.icon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="pt-6 border-t border-white/[0.07] space-y-3">
          <Link
            href="/"
            target="_blank"
            className="w-full flex items-center justify-between rounded-xl bg-white/[0.03] ring-1 ring-white/10 px-3.5 py-2.5 text-[11px] uppercase tracking-[0.16em] text-stone hover:text-gold-light"
          >
            Public Site <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <div className="px-1">
            <p className="text-xs text-ivory font-medium truncate">
              {overview?.admin.full_name || initialAdmin.full_name}
            </p>
            <p className="text-[11px] text-stone-dim truncate">
              {overview?.admin.email || initialAdmin.email}
            </p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 rounded-full bg-white/[0.05] hover:bg-rose-alert/15 ring-1 ring-white/10 hover:ring-rose-alert/35 px-4 py-2 text-[11px] uppercase tracking-[0.16em] text-ivory hover:text-rose-alert transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Top Header & Tabs */}
        <div className="lg:hidden sticky top-0 z-30 bg-obsidian/92 backdrop-blur-xl border-b border-white/[0.08] px-4 py-3 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <BrandLogo
              logoUrl={overview?.settings.logo_url}
              brandName="GFD Admin"
              size="sm"
              showWordmark
            />
            <div className="flex items-center gap-2">
              <Link
                href="/"
                target="_blank"
                className="h-9 w-9 rounded-full bg-white/[0.05] flex items-center justify-center text-stone"
                aria-label="Open public website"
              >
                <ExternalLink className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="h-9 w-9 rounded-full bg-white/[0.05] flex items-center justify-center text-stone"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[10px] uppercase tracking-[0.16em] font-medium cursor-pointer ${
                    active
                      ? "bg-gold/18 text-gold-light ring-1 ring-gold/40"
                      : "bg-white/[0.04] text-stone"
                  }`}
                >
                  <item.icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <main className="flex-1 p-4 sm:p-6 lg:p-10 max-w-6xl w-full mx-auto space-y-6">
          {overview?.mode === "local_pg" && (
            <div className="rounded-2xl bg-amber-warn/[0.08] ring-1 ring-amber-warn/35 px-4 py-3 text-xs text-amber-warn">
              <strong>Local PostgreSQL (PGlite) Dev Mode:</strong> Running against the exact{" "}
              <code className="font-mono">supabase/migrations/0001_initial_schema.sql</code>{" "}
              schema locally. Configure Supabase environment variables before deploying live.
            </div>
          )}

          {loading || !overview ? (
            <div className="py-28 flex flex-col items-center gap-3 text-stone">
              <Loader2 className="h-6 w-6 animate-spin text-gold" />
              <p className="text-xs uppercase tracking-[0.22em]">Loading control room...</p>
            </div>
          ) : tab === "overview" ? (
            <AdminOverviewTab
              session={overview.session}
              stats={overview.stats}
              actualTotals={overview.actualTotals}
              remainingMs={remainingMs}
              publicUrl={overview.publicUrl}
              onNavigateTab={(t) => setTab(t as TabId)}
            />
          ) : tab === "contestants" ? (
            <AdminContestantsTab onDataChanged={fetchOverview} />
          ) : tab === "voting" ? (
            <AdminVotingTab
              session={overview.session}
              stats={overview.stats}
              actualTotals={overview.actualTotals}
              remainingMs={remainingMs}
              onDataChanged={fetchOverview}
            />
          ) : tab === "results" ? (
            <AdminResultsTab onDataChanged={fetchOverview} />
          ) : tab === "audit" ? (
            <AdminAuditTab />
          ) : (
            <AdminBrandQrTab onDataChanged={fetchOverview} />
          )}
        </main>
      </div>
    </div>
  );
}
