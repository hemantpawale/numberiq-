"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Cell,
} from "recharts";
import { BarChart3 } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Card, EmptyState, PageHeader, Skeleton } from "@/components/ui/primitives";
import { getOperatorBadgeClass, getOperatorColor, formatNumber } from "@/lib/utils";

export default function AnalyticsPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["operator-analytics"],
    queryFn: async () => {
      const res = await fetch("/api/analytics", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const operators = (data?.operators || []) as { operator: string; count: number; avg_ms: number }[];
  const circles = (data?.circles || []) as { circle: string; count: number }[];
  const rawBreakdown = (data?.rawBreakdown || []) as { raw_operator: string; normalized_operator: string; count: number }[];

  return (
    <AppShell>
      <PageHeader
        title="Operator Analytics"
        description="Consolidated operator distribution, telecom circle density, and raw provider normalization mapping."
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-5">
          <h2 className="text-sm font-semibold mb-4">Verified Numbers by Operator</h2>
          <div className="h-72">
            {isLoading ? (
              <Skeleton className="h-full" />
            ) : operators.length === 0 ? (
              <EmptyState icon={<BarChart3 className="w-6 h-6" />} title="No analytics data" description="Verify numbers to populate operator analytics." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={operators}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis dataKey="operator" tick={{ fontSize: 11, fill: "#64748B" }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Numbers" radius={[6, 6, 0, 0]}>
                    {operators.map((op) => (
                      <Cell key={op.operator} fill={getOperatorColor(op.operator)} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold mb-4">Top Telecom Circles</h2>
          <div className="h-72">
            {isLoading ? (
              <Skeleton className="h-full" />
            ) : circles.length === 0 ? (
              <EmptyState icon={<BarChart3 className="w-6 h-6" />} title="No circle data" description="Circle distribution appears after successful lookups." />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={circles} layout="vertical" margin={{ left: 30 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} />
                  <YAxis type="category" dataKey="circle" width={120} tick={{ fontSize: 10, fill: "#64748B" }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Numbers" fill="#2563EB" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>

        <Card className="lg:col-span-2 overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--border-subtle)]">
            <h2 className="text-sm font-semibold">Provider Normalization Mapping (Raw → Unified)</h2>
            <p className="text-xs text-[var(--text-secondary)]">Preserves original Datayuge provider value while merging Vodafone & Idea into Vi.</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Raw Provider Value</th>
                  <th className="px-4 py-2.5 font-medium">Normalized Operator</th>
                  <th className="px-4 py-2.5 font-medium text-right">Count</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {rawBreakdown.length === 0 ? (
                  <tr><td colSpan={3} className="px-4 py-8 text-center text-xs text-[var(--text-secondary)]">No data yet</td></tr>
                ) : rawBreakdown.map((r, i) => (
                  <tr key={i}>
                    <td className="px-4 py-2.5 font-mono text-xs">{r.raw_operator}</td>
                    <td className="px-4 py-2.5"><Badge className={getOperatorBadgeClass(r.normalized_operator)}>{r.normalized_operator}</Badge></td>
                    <td className="px-4 py-2.5 text-right font-semibold">{formatNumber(r.count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </div>
    </AppShell>
  );
}
