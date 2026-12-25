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

  const { data: countsData } = useQuery({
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
          <>
            {hasPerm(PERMISSIONS.HISTORY_DELETE) && selectedIds.length > 0 && (
              <Button variant="danger" size="sm" onClick={() => void handleBulkDelete()}>
                <Trash2 className="w-3.5 h-3.5" />
                Delete ({selectedIds.length})
              </Button>
            )}
            {hasPerm(PERMISSIONS.REPORTS_EXPORT) && (
              <div ref={menuRef} className="relative inline-block">
                <Button
                  size="sm"
                  variant="primary"
                  loading={downloading}
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                >
                  <Download className="w-4 h-4" />
                  Download
                  <ChevronDown className="w-3.5 h-3.5 ml-0.5" />
                </Button>

                {menuOpen && (
                  <div
                    role="menu"
                    className="absolute right-0 mt-2 w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1.5"
                  >
                    <button
                      type="button"
                      disabled={counts.all === 0}
                      onClick={() =>
                        void runDownload({ statuses: ["ALL"], fallbackName: "NumberIQ-All-Records.xlsx" })
                      }
                      className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <span className="font-medium">All Records</span>
                      <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold">
                        {formatNumber(counts.all)}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={counts.filtered === 0}
                      onClick={() =>
                        void runDownload({
                          statuses: status ? [status] : ["ALL"],
                          useFilters: true,
                          fallbackName: "NumberIQ-Custom-Results.xlsx",
                        })
                      }
                      className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <span>Filtered Records</span>
                      <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold">
                        {formatNumber(counts.filtered)}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedIds.length === 0}
                      onClick={() =>
                        void runDownload({
                          statuses: ["ALL"],
                          useSelected: true,
                          fallbackName: "NumberIQ-Custom-Results.xlsx",
                        })
                      }
                      className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <span>Selected Records</span>
                      <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold">
                        {formatNumber(selectedIds.length)}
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
                      onClick={() => {
                        setMenuOpen(false);
                        setCustomOpen(true);
                      }}
                      className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2563EB] flex items-center gap-2 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 cursor-pointer"
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" />
                      Custom Download
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        }
      />

      {/* Filter Bar */}
      <Card className="p-4 mb-4">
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
          <div className="flex gap-1.5 items-center">
            <Input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="text-xs px-2" />
            {(search || operator || status || mode || dateFrom || dateTo) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => { setSearch(""); setOperator(""); setStatus(""); setMode(""); setDateFrom(""); setDateTo(""); setPage(1); }}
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
