"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, PageHeader, Skeleton } from "@/components/ui/primitives";
import { formatDuration, formatNumber, getStatusBadgeClass } from "@/lib/utils";

export default function ApiUsagePage() {
  const { data, isLoading } = useQuery({
    queryKey: ["api-usage"],
    queryFn: async () => {
      const res = await fetch("/api/admin/api-usage", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const s = data?.summary;

  return (
    <AppShell>
      <PageHeader
        title="API Usage & Cost Management"
        description="Track live requests, cache savings, duplicate prevention, and estimated usage costs."
      />

      {isLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { label: "Total Requests", value: formatNumber(s?.totalRequests) },
              { label: "Successful Lookups", value: formatNumber(s?.successfulRequests) },
              { label: "Failed Requests", value: formatNumber(s?.failedRequests) },
              { label: "Cached Reused", value: formatNumber(s?.cachedResults) },
              { label: "Duplicates Prevented", value: formatNumber(s?.duplicateSaved) },
              { label: "Today / Daily Limit", value: `${formatNumber(s?.todayCount)} / ${formatNumber(s?.dailyLimit)}` },
              { label: "Avg Response Time", value: formatDuration(s?.avgResponseMs) },
              { label: "Est. Cost (INR)*", value: `₹${s?.estimatedCost ?? 0}` },
            ].map((item) => (
              <Card key={item.label} className="p-4">
                <p className="text-xs text-[var(--text-secondary)]">{item.label}</p>
                <p className="text-xl font-semibold text-[var(--text-primary)] mt-1">{item.value}</p>
              </Card>
            ))}
          </div>

          <p className="text-xs text-[var(--text-secondary)]">
            * Cost values are local estimates based on the configured per-request rate in API Configuration. Datayuge wallet balance and subscription billing are not exposed by the API.{" "}
            <Badge className={getStatusBadgeClass(s?.mode === "LIVE" ? "SUCCESS" : "DEMO")}>Mode: {s?.mode || "DEMO"}</Badge>
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-semibold">Usage by Agency</h2>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-surface-muted)] text-left text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Agency</th>
                    <th className="px-4 py-2.5 font-medium text-right">Total</th>
                    <th className="px-4 py-2.5 font-medium text-right">Success</th>
                    <th className="px-4 py-2.5 font-medium text-right">Cached</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(data?.byAgency || []).map((a: Record<string, unknown>, i: number) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 font-medium">{String(a.agency_name)}</td>
                      <td className="px-4 py-2.5 text-right">{formatNumber(Number(a.total))}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600">{formatNumber(Number(a.succeeded))}</td>
                      <td className="px-4 py-2.5 text-right text-blue-600">{formatNumber(Number(a.cached))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
                <h2 className="text-sm font-semibold">Usage by User</h2>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-[var(--bg-surface-muted)] text-left text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">User</th>
                    <th className="px-4 py-2.5 font-medium text-right">Total</th>
                    <th className="px-4 py-2.5 font-medium text-right">Success</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {(data?.byUser || []).map((u: Record<string, unknown>, i: number) => (
                    <tr key={i}>
                      <td className="px-4 py-2.5 font-medium">{String(u.user_name)}</td>
                      <td className="px-4 py-2.5 text-right">{formatNumber(Number(u.total))}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600">{formatNumber(Number(u.succeeded))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>
        </div>
      )}
    </AppShell>
  );
}
