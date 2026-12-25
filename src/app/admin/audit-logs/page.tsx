"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, Input, PageHeader } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/utils";

export default function AuditLogsPage() {
  const [actionFilter, setActionFilter] = useState("");
  const { data } = useQuery({
    queryKey: ["audit-logs", actionFilter],
    queryFn: async () => {
      const res = await fetch(`/api/admin/audit-logs?action=${encodeURIComponent(actionFilter)}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  return (
    <AppShell>
      <PageHeader
        title="Audit Logs"
        description="Immutable activity trail of logins, verifications, API changes, and administrative actions."
      />
      <Card className="p-4 mb-4">
        <div className="relative max-w-sm">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} placeholder="Filter by action (e.g. AUTH, API)…" className="pl-10 sm:pl-10" />
        </div>
      </Card>
      <Card className="overflow-hidden">
        {/* Mobile APK Audit Cards */}
        <div className="md:hidden divide-y divide-[var(--border-subtle)]">
          {(data?.logs || []).map((l: Record<string, unknown>) => (
            <div key={String(l.id)} className="p-3.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge className="bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">{String(l.action)}</Badge>
                <span className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">{formatDateTime(String(l.created_at))}</span>
              </div>
              <p className="text-xs font-medium text-[var(--text-primary)]">{String(l.user_name || l.user_email || "System")} · <span className="font-mono text-[var(--text-secondary)]">{String(l.resource_type)}</span></p>
              {Boolean(l.details_json) && <p className="text-[11px] font-mono text-[var(--text-secondary)] truncate">{String(l.details_json)}</p>}
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[var(--bg-surface-muted)] text-left text-[var(--text-secondary)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Timestamp</th>
                <th className="px-4 py-2.5 font-medium">Action</th>
                <th className="px-4 py-2.5 font-medium">User</th>
                <th className="px-4 py-2.5 font-medium">Resource</th>
                <th className="px-4 py-2.5 font-medium">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(data?.logs || []).map((l: Record<string, unknown>) => (
                <tr key={String(l.id)}>
                  <td className="px-4 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">{formatDateTime(String(l.created_at))}</td>
                  <td className="px-4 py-2.5"><Badge className="bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">{String(l.action)}</Badge></td>
                  <td className="px-4 py-2.5">{String(l.user_name || l.user_email || "System")}</td>
                  <td className="px-4 py-2.5 font-mono text-[var(--text-secondary)]">{String(l.resource_type)}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-secondary)] max-w-xs truncate">{String(l.details_json || "—")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </AppShell>
  );
}
