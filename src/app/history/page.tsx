"use client";

import React, { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Search,
  Trash2,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  X,
  FileSpreadsheet,
  FolderArchive,
  SlidersHorizontal,
  Eye,
  Copy,
  Check,
  AlertCircle,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
} from "@/components/ui/primitives";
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

type StatusKey = "SUCCESS" | "FAILED" | "PENDING" | "INVALID" | "DUPLICATE";

const STATUS_OPTIONS: { key: StatusKey; label: string; countKey: string }[] = [
  { key: "SUCCESS", label: "Successful Records", countKey: "success" },
  { key: "FAILED", label: "Failed Records", countKey: "failed" },
  { key: "PENDING", label: "Pending Records", countKey: "pending" },
  { key: "INVALID", label: "Invalid Records", countKey: "invalid" },
  { key: "DUPLICATE", label: "Duplicate Records", countKey: "duplicate" },
];

export default function HistoryPage() {
  const { user, hasPerm } = useAuth();
  const { toast } = useToast();
  const isSuper = user?.role === "SUPER_ADMIN";
  const menuRef = useRef<HTMLDivElement>(null);

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [operator, setOperator] = useState("");
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [menuOpen, setMenuOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [customStatuses, setCustomStatuses] = useState<StatusKey[]>(["SUCCESS"]);
  const [customFormat, setCustomFormat] = useState<"XLSX" | "CSV">("XLSX");
  const [selectedRow, setSelectedRow] = useState<Record<string, unknown> | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [retryingFailed, setRetryingFailed] = useState(false);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [menuOpen]);

  const queryParams = new URLSearchParams({
    page: String(page),
    pageSize: "20",
    ...(search ? { search } : {}),
    ...(operator ? { operator } : {}),
    ...(status ? { status } : {}),
    ...(mode ? { mode } : {}),
    ...(dateFrom ? { dateFrom } : {}),
    ...(dateTo ? { dateTo } : {}),
  });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["verification-history", page, search, operator, status, mode, dateFrom, dateTo],
    queryFn: async () => {
      const res = await fetch(`/api/history?${queryParams.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load history");
      return res.json();
    },
  });

  const { data: countsData, refetch: refetchCounts } = useQuery({
    queryKey: ["history-export-counts", search, operator, status, mode, dateFrom, dateTo, selectedIds.length],
    queryFn: async () => {
      const res = await fetch("/api/history/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          countsOnly: true,
          search: search || undefined,
          operator: operator || undefined,
          mode: mode || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          ids: selectedIds,
        }),
      });
      if (!res.ok) return { counts: {} };
      return res.json();
    },
  });

  const counts = (countsData?.counts || {
    all: 0,
    filtered: 0,
    selected: selectedIds.length,
    success: 0,
    failed: 0,
    pending: 0,
    invalid: 0,
    duplicate: 0,
  }) as Record<string, number>;

  const handleRetryFailed = async () => {
    if (retryingFailed || (counts.failed || 0) === 0) return;
    setRetryingFailed(true);
    toast({
      type: "info",
      title: "Retry process started.",
      message: `Retrying ${counts.failed} failed record(s). Successful records will not be affected.`,
    });
    try {
      const res = await fetch("/api/history/retry", { method: "POST" });
      const d = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: d.error || "No failed records available to retry." });
        return;
      }
      toast({
        type: d.failedAgainCount === 0 ? "success" : "info",
        title: `Retry completed: ${d.succeededCount} verified, ${d.failedAgainCount} still failed.`,
      });
      await Promise.all([refetch(), refetchCounts()]);
    } catch {
      toast({ type: "error", title: "Retry request failed. Please try again." });
    } finally {
      setRetryingFailed(false);
    }
  };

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

  const runDownload = async (opts: {
    statuses: string[];
    useFilters?: boolean;
    useSelected?: boolean;
    format?: "XLSX" | "CSV";
    outputMode?: "combined" | "separate";
    fallbackName: string;
  }) => {
    setDownloading(true);
    try {
      const res = await fetch("/api/history/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          statuses: opts.statuses,
          ids: opts.useSelected ? selectedIds : undefined,
          search: opts.useFilters ? search || undefined : undefined,
          operator: opts.useFilters ? operator || undefined : undefined,
          mode: opts.useFilters ? mode || undefined : undefined,
          dateFrom: opts.useFilters ? dateFrom || undefined : undefined,
          dateTo: opts.useFilters ? dateTo || undefined : undefined,
          format: opts.format || "XLSX",
          outputMode: opts.outputMode || "combined",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast({ type: "error", title: "Download failed", message: err.error || "No records found." });
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const m = cd.match(/filename="?([^"]+)"?/i);
      const filename = m?.[1] || opts.fallbackName;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMenuOpen(false);
      setCustomOpen(false);
      toast({ type: "success", title: "Download ready", message: `${filename} downloaded.` });
    } catch {
      toast({ type: "error", title: "Network error", message: "Export failed." });
    } finally {
      setDownloading(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Verification History"
        description={`Browse, filter, and export strictly 4-column reports (${formatNumber(pagination.total)} total).`}
        actions={
          hasPerm(PERMISSIONS.HISTORY_DELETE) && selectedIds.length > 0 ? (
            <Button variant="danger" size="sm" onClick={() => void handleBulkDelete()}>
              <Trash2 className="w-3.5 h-3.5" />
              Delete ({selectedIds.length})
            </Button>
          ) : undefined
        }
      />

      {/* Unified Card matching the Bulk Verification reference layout */}
      <Card className="p-5 sm:p-6 space-y-5">
        {/* 7 Clickable Status Count Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: "Total", value: counts.all || 0, filter: "", color: "text-[var(--text-primary)]" },
            {
              label: "Processed",
              value: (counts.success || 0) + (counts.failed || 0),
              filter: null,
              color: "text-[var(--text-primary)]",
            },
            { label: "Successful", value: counts.success || 0, filter: "SUCCESS", color: "text-emerald-600" },
            { label: "Failed", value: counts.failed || 0, filter: "FAILED", color: "text-red-600" },
            { label: "Pending", value: counts.pending || 0, filter: "PENDING", color: "text-blue-600" },
            { label: "Invalid", value: counts.invalid || 0, filter: "INVALID", color: "text-amber-600" },
            { label: "Duplicates", value: counts.duplicate || 0, filter: "DUPLICATE", color: "text-slate-600" },
          ].map((card) => {
            const isClickable = card.filter !== null;
            const isActive = card.filter !== null && status === card.filter;
            return (
              <button
                key={card.label}
                type="button"
                disabled={!isClickable}
                onClick={() => {
                  if (card.filter === null) return;
                  setStatus(card.filter);
                  setSelectedIds([]);
                  setPage(1);
                }}
                className={`rounded-xl border p-3 text-center transition-all ${
                  isClickable ? "cursor-pointer hover:border-[#2563EB]/60" : "cursor-default"
                } ${
                  isActive
                    ? "border-[#2563EB] bg-blue-50/70 dark:bg-blue-950/30 ring-2 ring-blue-500/20"
                    : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                }`}
              >
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">{card.label}</p>
                <p className={`text-xl font-bold mt-0.5 ${card.color}`}>
                  {formatNumber(card.value)}
                </p>
              </button>
            );
          })}
        </div>

        {/* Ultra-simple Retry Failed Banner (shown ONLY when failed records exist) */}
        {(counts.failed || 0) > 0 && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                {formatNumber(counts.failed || 0)} failed record(s) found
              </p>
              <p className="text-xs text-red-700/90 dark:text-red-300/90 mt-0.5">
                Only failed records will be retried. Successful records will not be affected.
              </p>
            </div>
            <Button
              variant="danger"
              size="sm"
              loading={retryingFailed}
              disabled={retryingFailed}
              onClick={() => void handleRetryFailed()}
              className="shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
              {retryingFailed
                ? "Retrying Failed…"
                : `Retry Failed (${formatNumber(counts.failed || 0)})`}
            </Button>
          </div>
        )}

        {/* Action Bar: Download Excel Dropdown + Direct Reset */}
        {hasPerm(PERMISSIONS.REPORTS_EXPORT) && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div ref={menuRef} className="relative inline-block">
              <Button
                size="sm"
                variant="primary"
                loading={downloading}
                disabled={(counts.all || 0) === 0}
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
              >
                <Download className="w-4 h-4" />
                Download Excel
                <ChevronDown className="w-3.5 h-3.5 ml-0.5" />
              </Button>

              {menuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 mt-2 w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1.5"
                >
                  <button
                    type="button"
                    disabled={(counts.all || 0) === 0}
                    onClick={() =>
                      void runDownload({ statuses: ["ALL"], fallbackName: "NumberIQ-All-Records.xlsx" })
                    }
                    className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <span className="font-medium">All Records</span>
                    <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold">
                      {formatNumber(counts.all || 0)}
                    </span>
                  </button>

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  {STATUS_OPTIONS.map((opt) => {
                    const c = counts[opt.countKey] || 0;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={c === 0}
                        onClick={() =>
                          void runDownload({
                            statuses: [opt.key],
                            fallbackName: `NumberIQ-${opt.key.toLowerCase()}.xlsx`,
                          })
                        }
                        className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <span>{opt.label}</span>
                        <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold">
                          {formatNumber(c)}
                        </span>
                      </button>
                    );
                  })}

                  <div className="my-1 border-t border-[var(--border-subtle)]" />

                  <button
                    type="button"
                    disabled={(counts.all || 0) === 0}
                    onClick={() => {
                      setMenuOpen(false);
                      setCustomOpen(true);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2563EB] flex items-center gap-2 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 disabled:opacity-45 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Custom Download
                  </button>
                </div>
              )}
            </div>

            {selectedIds.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                loading={downloading}
                onClick={() =>
                  void runDownload({
                    statuses: ["ALL"],
                    useSelected: true,
                    format: "XLSX",
                    fallbackName: "NumberIQ-Selected-Records.xlsx",
                  })
                }
              >
                <Download className="w-3.5 h-3.5" />
                Download Selected ({formatNumber(selectedIds.length)})
              </Button>
            )}

            {(search || operator || status || mode || dateFrom || dateTo) && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setOperator("");
                  setStatus("");
                  setMode("");
                  setDateFrom("");
                  setDateTo("");
                  setSelectedIds([]);
                  setPage(1);
                }}
              >
                <X className="w-3.5 h-3.5" />
                Clear Filters
              </Button>
            )}
          </div>
        )}

        {/* Divider & Section Title + Filters */}
        <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Full Verification Results ({formatNumber(pagination.total)})
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Click any status card above or row below to filter, inspect error details, or download strictly 4-column Excel sheets.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="relative lg:col-span-2">
              <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search number, ref ID, customer…"
                className="pl-10 sm:pl-10"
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
              <option value="PENDING">Pending</option>
              <option value="DUPLICATE">Duplicate</option>
            </Select>
            <Select value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}>
              <option value="">All Modes</option>
              <option value="DEMO">Demo</option>
              <option value="LIVE">Live</option>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="text-xs px-2" />
          </div>
        </div>

        {/* Data Grid */}
        <div className="rounded-xl border border-[var(--border-subtle)] overflow-hidden">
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
            {/* Mobile APK-Style History Cards */}
            <div className="md:hidden divide-y divide-[var(--border-subtle)]">
              {rows.map((r) => {
                const id = String(r.id);
                const checked = selectedIds.includes(id);
                return (
                  <div
                    key={id}
                    onClick={() => setSelectedRow(r)}
                    className="p-3.5 space-y-2 active:bg-[var(--bg-surface-muted)]/60 cursor-pointer transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, id] : prev.filter((x) => x !== id)
                            )
                          }
                          className="mt-1 shrink-0"
                          aria-label={`Select ${String(r.request_ref)}`}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-mono font-semibold text-[var(--text-primary)] truncate">
                            {r.normalized_number
                              ? formatIndianDisplay(String(r.normalized_number))
                              : String(r.original_input)}
                          </p>
                          <p className="text-[11px] font-mono text-[var(--text-secondary)] truncate">
                            {String(r.request_ref)}
                            {isSuper && r.user_name ? ` · ${String(r.user_name)}` : ""}
                          </p>
                        </div>
                      </div>
                      <Badge className={getStatusBadgeClass(String(r.status))}>
                        {r.is_cached ? "CACHED" : String(r.status)}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 pl-6">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge
                          className={getOperatorBadgeClass(
                            String(r.normalized_operator || "Unknown")
                          )}
                        >
                          {String(r.normalized_operator || "Unknown")}
                        </Badge>
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          {formatDateTime(String(r.created_at))}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#2563EB]">
                        <Eye className="w-3.5 h-3.5" /> Details
                      </span>
                    </div>
                    {Boolean(r.error_reason) && (
                      <p className="pl-6 text-[11px] text-red-600 line-clamp-1">
                        {String(r.error_reason)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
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
                    <th className="px-4 py-3 font-medium text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {rows.map((r) => {
                    const id = String(r.id);
                    return (
                      <tr
                        key={id}
                        onClick={() => setSelectedRow(r)}
                        className="hover:bg-[var(--bg-surface-muted)]/60 cursor-pointer transition-colors"
                      >
                        <td
                          className="px-4 py-2.5"
                          onClick={(e) => e.stopPropagation()}
                        >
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
                        <td
                          className="px-4 py-2.5 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setSelectedRow(r)}
                            title="View full details"
                            aria-label={`View details for ${String(r.request_ref)}`}
                          >
                            <Eye className="w-4 h-4 text-[#2563EB]" />
                          </Button>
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
        </div>
      </Card>

      <Modal
        open={Boolean(selectedRow)}
        onClose={() => {
          setSelectedRow(null);
          setCopiedRef(false);
        }}
        title={
          selectedRow?.normalized_number
            ? formatIndianDisplay(String(selectedRow.normalized_number))
            : String(selectedRow?.original_input || "Verification Details")
        }
        description={
          selectedRow
            ? `Ref: ${String(selectedRow.request_ref)} · ${String(selectedRow.lookup_mode || "DEMO")} Mode`
            : undefined
        }
      >
        {selectedRow && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={getStatusBadgeClass(String(selectedRow.status))}>
                {selectedRow.is_cached ? "CACHED" : String(selectedRow.status)}
              </Badge>
              <Badge
                className={
                  selectedRow.lookup_mode === "DEMO"
                    ? getStatusBadgeClass("DEMO")
                    : getStatusBadgeClass("SUCCESS")
                }
              >
                {String(selectedRow.lookup_mode)}
              </Badge>
              <Badge
                className={getOperatorBadgeClass(
                  String(selectedRow.normalized_operator || "Unknown")
                )}
              >
                {String(selectedRow.normalized_operator || "Unknown")}
              </Badge>
            </div>

            {Boolean(selectedRow.error_reason) && (
              <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-red-700 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Failure / Error Reason</p>
                  <p className="mt-0.5 break-words">{String(selectedRow.error_reason)}</p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div>
                <p className="text-[var(--text-secondary)]">Original Input</p>
                <p className="font-mono font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.original_input || "—")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Normalized Number</p>
                <p className="font-mono font-medium text-[var(--text-primary)] mt-0.5">
                  {selectedRow.normalized_number
                    ? formatIndianDisplay(String(selectedRow.normalized_number))
                    : "Not Available"}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Current Operator</p>
                <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.normalized_operator || "Unknown")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Raw Provider Operator</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.raw_operator || "Not Available")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Telecom Circle</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.telecom_circle || "Not Available")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">MNP Status</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.mnp_status || "Not Available")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">API Provider</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.provider_name || "Not Available")} (
                  {String(selectedRow.api_version || "V1")})
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Processing Time</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {formatDuration(Number(selectedRow.processing_ms || 0))}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Customer / Company</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.customer_name || "Not Available")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Reference / Customer Ref</p>
                <p className="font-mono text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.customer_ref || "Not Available")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Searched By</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {String(selectedRow.user_name || "System")}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-secondary)]">Verified Timestamp</p>
                <p className="font-medium text-[var(--text-primary)] mt-0.5">
                  {formatDateTime(String(selectedRow.created_at))}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  const summary = [
                    `Ref: ${String(selectedRow.request_ref)}`,
                    `Number: ${String(selectedRow.normalized_number || selectedRow.original_input)}`,
                    `Operator: ${String(selectedRow.normalized_operator || "Unknown")}`,
                    `Circle: ${String(selectedRow.telecom_circle || "Not Available")}`,
                    `Status: ${String(selectedRow.status)}`,
                    selectedRow.error_reason ? `Error: ${String(selectedRow.error_reason)}` : "",
                  ]
                    .filter(Boolean)
                    .join("\n");
                  await navigator.clipboard.writeText(summary);
                  setCopiedRef(true);
                  setTimeout(() => setCopiedRef(false), 1800);
                }}
              >
                {copiedRef ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                {copiedRef ? "Copied" : "Copy Details"}
              </Button>
              <Button size="sm" onClick={() => setSelectedRow(null)}>
                Close
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Custom History Download"
        description="Exports strictly 4 columns: Sr. No., Company Name, Mobile No., Operator."
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Format</label>
              <Select value={customFormat} onChange={(e) => setCustomFormat(e.target.value as "XLSX" | "CSV")}>
                <option value="XLSX">Excel (.xlsx)</option>
                <option value="CSV">CSV (.csv)</option>
              </Select>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Date To</label>
              <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="text-xs" />
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {STATUS_OPTIONS.map((opt) => {
              const c = counts[opt.countKey] || 0;
              const checked = customStatuses.includes(opt.key);
              return (
                <label
                  key={opt.key}
                  className={`flex items-center justify-between px-3.5 py-2 text-xs ${
                    c === 0 ? "opacity-45 cursor-not-allowed" : "cursor-pointer hover:bg-[var(--bg-surface-muted)]/60"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={c === 0}
                      checked={checked && c > 0}
                      onChange={() =>
                        setCustomStatuses((prev) =>
                          prev.includes(opt.key) ? prev.filter((k) => k !== opt.key) : [...prev, opt.key]
                        )
                      }
                      className="accent-[#2563EB]"
                    />
                    {opt.label.replace(" Records", "")}
                  </span>
                  <span className="text-[var(--text-secondary)]">{formatNumber(c)}</span>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Button
              size="sm"
              loading={downloading}
              disabled={customStatuses.length === 0}
              onClick={() =>
                void runDownload({
                  statuses: customStatuses,
                  useFilters: true,
                  format: customFormat,
                  outputMode: "combined",
                  fallbackName: `NumberIQ-Custom-Results.${customFormat.toLowerCase()}`,
                })
              }
            >
              <FileSpreadsheet className="w-4 h-4" />
              Combined File
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={downloading}
              disabled={customStatuses.length === 0}
              onClick={() =>
                void runDownload({
                  statuses: customStatuses,
                  useFilters: true,
                  format: customFormat,
                  outputMode: "separate",
                  fallbackName: "NumberIQ-Status-Wise-Results.zip",
                })
              }
            >
              <FolderArchive className="w-4 h-4" />
              Separate Files (ZIP)
            </Button>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
