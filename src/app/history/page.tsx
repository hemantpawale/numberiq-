"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, Trash2, Download, ChevronLeft, ChevronRight, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { SUPPORTED_OPERATORS } from "@/lib/phone";
import {
  formatDateTime,
  formatDuration,
  formatIndianDisplay,
  formatNumber,
  getOperatorBadgeClass,
  getStatusBadgeClass,
} from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";
import { PERMISSIONS } from "@/lib/rbac";

export default function HistoryPage() {
  const { user, hasPerm } = useAuth();
  const { toast } = useToast();
  const isSuper = user?.role === "SUPER_ADMIN";

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [operator, setOperator] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const queryParams = new URLSearchParams({
    page: String(page),
    pageSize: "20",
    ...(search ? { search } : {}),
    ...(operator ? { operator } : {}),
    ...(status ? { status } : {}),
    ...(mode ? { mode } : {}),
  });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["verification-history", page, search, operator, status, mode],
    queryFn: async () => {
      const res = await fetch(`/api/history?${queryParams.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load history");
      return res.json();
    },
  });

  const rows = (data?.rows || []) as Record<string, unknown>[];
  const pagination = data?.pagination || { page: 1, totalPages: 1, total: 0 };

  const toggleSelectAll = () => {
    if (selectedIds.length === rows.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(rows.map((r) => String(r.id)));
    }
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    if (!window.confirm(`Delete ${selectedIds.length} verification record(s)?`)) return;
    const res = await fetch("/api/history", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds }),
    });
    if (res.ok) {
      toast({ type: "success", title: "Records deleted", message: `${selectedIds.length} removed.` });
      setSelectedIds([]);
      void refetch();
    }
  };

  const handleExport = async (format: "XLSX" | "CSV") => {
    const res = await fetch("/api/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: `Verification History Export (${format})`,
        reportType: "VERIFICATION_SUMMARY",
        format,
        operator: operator || undefined,
        status: status || undefined,
      }),
    });
    const d = await res.json();
    if (res.ok && d.report?.id) {
      toast({ type: "success", title: "Report generated", message: "Starting download…" });
      window.location.href = `/api/reports/${d.report.id}/download`;
    } else {
      toast({ type: "error", title: "Export failed", message: d.error });
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Verification History"
        description={`Browse, filter, and export all verification records (${formatNumber(pagination.total)} total).`}
        actions={
          <>
            {hasPerm(PERMISSIONS.HISTORY_DELETE) && selectedIds.length > 0 && (
              <Button variant="danger" size="sm" onClick={() => void handleBulkDelete()}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete ({selectedIds.length})
              </Button>
            )}
            {hasPerm(PERMISSIONS.REPORTS_EXPORT) && (
              <>
                <Button variant="outline" size="sm" onClick={() => void handleExport("CSV")}>
                  <Download className="w-3.5 h-3.5" /> CSV
                </Button>
                <Button variant="outline" size="sm" onClick={() => void handleExport("XLSX")}>
                  <Download className="w-3.5 h-3.5" /> Excel
                </Button>
              </>
            )}
          </>
        }
      />

      {/* Filter Bar */}
      <Card className="p-4 mb-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-3" />
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search number, ref ID, customer…"
              className="pl-9"
            />
          </div>
          <Select value={operator} onChange={(e) => { setOperator(e.target.value); setPage(1); }}>
            <option value="">All Operators</option>
            {SUPPORTED_OPERATORS.map((op) => <option key={op} value={op}>{op}</option>)}
          </Select>
          <Select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">All Statuses</option>
            <option value="SUCCESS">Success</option>
            <option value="CACHED">Cached</option>
            <option value="FAILED">Failed</option>
            <option value="INVALID">Invalid</option>
          </Select>
          <div className="flex gap-2">
            <Select value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}>
              <option value="">All Modes</option>
              <option value="DEMO">Demo</option>
              <option value="LIVE">Live</option>
            </Select>
            {(search || operator || status || mode) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setSearch(""); setOperator(""); setStatus(""); setMode(""); setPage(1); }}
                title="Clear filters"
              >
                <X className="w-4 h-4" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Data Grid */}
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={<Search className="w-6 h-6" />}
            title="No matching verification records"
            description="Try adjusting your search or filter criteria."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <input
                        type="checkbox"
                        checked={rows.length > 0 && selectedIds.length === rows.length}
                        onChange={toggleSelectAll}
                        aria-label="Select all rows"
                      />
                    </th>
                    <th className="px-4 py-3 font-medium">Reference</th>
                    {isSuper && <th className="px-4 py-3 font-medium">User</th>}
                    <th className="px-4 py-3 font-medium">Mobile Number</th>
                    <th className="px-4 py-3 font-medium">Operator</th>
                    <th className="px-4 py-3 font-medium">Circle</th>
                    <th className="px-4 py-3 font-medium">Status</th>
                    <th className="px-4 py-3 font-medium">Mode</th>
                    <th className="px-4 py-3 font-medium">Time</th>
                    <th className="px-4 py-3 font-medium">Verified At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {rows.map((r) => {
                    const id = String(r.id);
                    return (
                      <tr key={id} className="hover:bg-[var(--bg-surface-muted)]/40">
                        <td className="px-4 py-2.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(id)}
                            onChange={(e) =>
                              setSelectedIds((prev) =>
                                e.target.checked ? [...prev, id] : prev.filter((x) => x !== id)
                              )
                            }
                            aria-label={`Select ${String(r.request_ref)}`}
                          />
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {String(r.request_ref)}
                        </td>
                        {isSuper && (
                          <td className="px-4 py-2.5 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {String(r.user_name || "System")}
                          </td>
                        )}
                        <td className="px-4 py-2.5 font-mono text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
                          {r.normalized_number ? formatIndianDisplay(String(r.normalized_number)) : String(r.original_input)}
                        </td>
                        <td className="px-4 py-2.5">
                          {r.normalized_operator ? (
                            <Badge className={getOperatorBadgeClass(String(r.normalized_operator))}>
                              {String(r.normalized_operator)}
                            </Badge>
                          ) : (
                            <span className="text-xs text-[var(--text-secondary)]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {String(r.telecom_circle || "Not Available")}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge className={getStatusBadgeClass(String(r.status))}>
                            {r.is_cached ? "CACHED" : String(r.status)}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge className={r.lookup_mode === "DEMO" ? getStatusBadgeClass("DEMO") : getStatusBadgeClass("SUCCESS")}>
                            {String(r.lookup_mode)}
                          </Badge>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {formatDuration(Number(r.processing_ms || 0))}
                        </td>
                        <td className="px-4 py-2.5 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {formatDateTime(String(r.created_at))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({formatNumber(pagination.total)} records)
              </span>
              <div className="flex gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </AppShell>
  );
}
