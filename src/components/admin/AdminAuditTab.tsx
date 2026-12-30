"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, History, Loader2 } from "lucide-react";
import type { AuditLogRow } from "@/lib/types";

export function AdminAuditTab() {
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admin/audit", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { logs?: AuditLogRow[] }) => setLogs(d.logs || []))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs uppercase tracking-[0.2em] text-stone">
        <Loader2 className="h-4 w-4 animate-spin text-gold" /> Loading audit trail...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="text-[10px] uppercase tracking-[0.26em] text-gold font-medium">
          Append-Only Compliance Trail
        </p>
        <h2 className="font-serif text-3xl text-ivory">Administrative Audit Log</h2>
        <p className="text-xs text-stone mt-1">
          Append-only administrative trail protected by locked Firestore Security Rules and
          server-only write endpoints.
        </p>
      </div>

      <div className="gfd-bezel">
        <div className="gfd-bezel-inner divide-y divide-white/[0.06]">
          {logs.map((log) => {
            const expanded = expandedId === log.id;
            const hasDiff = Boolean(log.previous_value || log.new_value);
            return (
              <div key={log.id} className="p-4 sm:p-5 space-y-2.5">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : log.id)}
                  className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    {hasDiff ? (
                      expanded ? (
                        <ChevronDown className="h-4 w-4 text-gold shrink-0" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-stone shrink-0" />
                      )
                    ) : (
                      <History className="h-4 w-4 text-stone-dim shrink-0" />
                    )}
                    <span className="rounded-full bg-gold/12 ring-1 ring-gold/30 px-2.5 py-0.5 text-[10px] font-mono text-gold-light shrink-0">
                      {log.action}
                    </span>
                    <span className="text-xs text-ivory truncate">
                      {log.admin_email || "system"}
                    </span>
                  </div>
                  <span className="text-[11px] text-stone-dim tabular-nums shrink-0 pl-6 sm:pl-0">
                    {new Date(log.created_at).toLocaleString()}
                  </span>
                </button>

                {log.reason && (
                  <p className="text-xs text-stone pl-6 leading-relaxed">{log.reason}</p>
                )}

                {expanded && hasDiff && (
                  <div className="pl-6 grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div className="rounded-xl bg-obsidian p-3 ring-1 ring-white/10 overflow-x-auto">
                      <p className="text-[9px] uppercase tracking-[0.22em] text-stone-dim mb-1.5">
                        Previous Value
                      </p>
                      <pre className="font-mono text-[10px] text-stone whitespace-pre-wrap break-all">
                        {log.previous_value
                          ? JSON.stringify(log.previous_value, null, 2)
                          : "null"}
                      </pre>
                    </div>
                    <div className="rounded-xl bg-obsidian p-3 ring-1 ring-gold/25 overflow-x-auto">
                      <p className="text-[9px] uppercase tracking-[0.22em] text-gold mb-1.5">
                        New Value
                      </p>
                      <pre className="font-mono text-[10px] text-gold-light/90 whitespace-pre-wrap break-all">
                        {log.new_value ? JSON.stringify(log.new_value, null, 2) : "null"}
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {logs.length === 0 && (
            <p className="py-12 text-center text-sm text-stone">
              No administrative actions recorded yet.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
