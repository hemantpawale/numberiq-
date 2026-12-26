"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Upload,
  FileSpreadsheet,
  Download,
  Play,
  Pause,
  XCircle,
  CheckCircle2,
  ClipboardPaste,
  ArrowRight,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Eye,
  Copy,
  Check,
  RefreshCw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { StatusDownloadMenu } from "@/components/status-download-menu";
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatIndianDisplay,
  formatNumber,
  getOperatorBadgeClass,
  getStatusBadgeClass,
} from "@/lib/utils";
import { useToast } from "@/components/providers";

interface UploadResult {
  fileId: string;
  originalName: string;
  sizeBytes: number;
  sheetNames: string[];
  activeSheet: string;
  headers: string[];
  detectedMapping: {
    mobileColumns: string[];
    nameColumn: string;
    refColumn: string;
  };
  totalRows: number;
  previewRows: Record<string, string>[];
}

interface CleaningSummary {
  totalRecords: number;
  validRecords: number;
  invalidRecords: number;
  duplicateRecords: number;
  emptyRecords: number;
  cachedRecords: number;
  uniqueToLookup: number;
  estimatedMode: "DEMO" | "LIVE";
}

interface LiveProgress {
  jobId: string;
  jobCode: string;
  status: string;
  totalRecords: number;
  processedRecords: number;
  successRecords: number;
  failedRecords: number;
  pendingRecords: number;
  invalidRecords: number;
  duplicateRecords: number;
  cachedRecords: number;
  progressPct: number;
  speedPerSec: number;
  etaSeconds: number | null;
}

interface JobItemRow {
  id: string;
  row_number: number;
  customer_ref: string | null;
  customer_name: string | null;
  original_number: string;
  normalized_number: string | null;
  original_data_json: string | null;
  format_valid: number;
  is_duplicate: number;
  is_cached: number;
  status: string;
  raw_operator: string | null;
  normalized_operator: string | null;
  telecom_circle: string | null;
  mnp_status: string | null;
  provider_name: string | null;
  lookup_mode: string | null;
  error_reason: string | null;
  processing_ms: number | null;
  verified_at: string | null;
}

interface JobReportRow {
  id: string;
  report_code: string;
  name: string;
  format: string;
  size_bytes: number;
  created_at: string;
}

export default function BulkVerificationPage() {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sourceMode, setSourceMode] = useState<"file" | "paste">("file");
  const [uploading, setUploading] = useState(false);
  const [uploadData, setUploadData] = useState<UploadResult | null>(null);
  const [selectedSheet, setSelectedSheet] = useState("");
  const [mobileCol, setMobileCol] = useState("");
  const [nameCol, setNameCol] = useState("");
  const [refCol, setRefCol] = useState("");
  const [manualText, setManualText] = useState("");
  const [jobName, setJobName] = useState("");
  const [concurrency, setConcurrency] = useState(4);
  const [forceRefresh, setForceRefresh] = useState(false);

  const [summary, setSummary] = useState<CleaningSummary | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [liveProgress, setLiveProgress] = useState<LiveProgress | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Inline full results state
  const [resultItems, setResultItems] = useState<JobItemRow[]>([]);
  const [jobReports, setJobReports] = useState<JobReportRow[]>([]);
  const [resultsPage, setResultsPage] = useState(1);
  const [resultsTotalPages, setResultsTotalPages] = useState(1);
  const [resultsTotal, setResultsTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState("");
  const [loadingItems, setLoadingItems] = useState(false);
  const [inspectItem, setInspectItem] = useState<JobItemRow | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Bulk Retry All Failed State (strictly FAILED records only)
  const [retryConfirmOpen, setRetryConfirmOpen] = useState(false);
  const [bulkRetrying, setBulkRetrying] = useState(false);

  const fetchJobResults = useCallback(
    async (jobId: string, page: number, status: string) => {
      setLoadingItems(true);
      try {
        const params = new URLSearchParams({
          page: String(page),
          pageSize: "25",
          ...(status ? { status } : {}),
        });
        const res = await fetch(`/api/jobs/${jobId}?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = await res.json();
        setResultItems((data.items || []) as JobItemRow[]);
        setJobReports((data.reports || []) as JobReportRow[]);
        setResultsTotalPages(data.pagination?.totalPages || 1);
        setResultsTotal(data.pagination?.total || 0);
      } finally {
        setLoadingItems(false);
      }
    },
    []
  );

  // Fetch results whenever job updates, page changes, or filter changes
  useEffect(() => {
    if (!liveProgress?.jobId) return;
    void fetchJobResults(liveProgress.jobId, resultsPage, statusFilter);
  }, [
    liveProgress?.jobId,
    liveProgress?.processedRecords,
    liveProgress?.status,
    resultsPage,
    statusFilter,
    fetchJobResults,
  ]);

  // Subscribe to SSE when a job is active
  useEffect(() => {
    if (!liveProgress?.jobId) return;
    if (["COMPLETED", "CANCELLED"].includes(liveProgress.status)) return;

    const es = new EventSource(`/api/jobs/${liveProgress.jobId}/stream`);
    es.onmessage = (event) => {
      try {
        const next = JSON.parse(event.data) as LiveProgress;
        setLiveProgress(next);
        if (next.status === "COMPLETED") {
          toast({
            type: "success",
            title: "Bulk verification completed",
            message: `Job ${next.jobCode} finished. Excel and CSV reports are ready.`,
          });
          es.close();
        }
      } catch {
        // ignore malformed chunk
      }
    };
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [liveProgress?.jobId, liveProgress?.status, toast]);

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setSummary(null);
    setLiveProgress(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/bulk/upload", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: "Upload failed", message: data.error });
        return;
      }
      setUploadData(data);
      setSelectedSheet(data.activeSheet);
      setMobileCol(data.detectedMapping?.mobileColumns?.[0] || data.headers?.[0] || "");
      setNameCol(data.detectedMapping?.nameColumn || "");
      setRefCol(data.detectedMapping?.refColumn || "");
      setJobName(file.name.replace(/\.[^.]+$/, ""));
      toast({ type: "success", title: "File uploaded", message: `${data.totalRows} rows detected.` });
    } catch {
      toast({ type: "error", title: "Upload error", message: "Could not upload file." });
    } finally {
      setUploading(false);
    }
  };

  const runPreviewCleaning = async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/bulk/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          previewOnly: true,
          fileId: sourceMode === "file" ? uploadData?.fileId : undefined,
          sheetName: selectedSheet || undefined,
          mobileColumns: mobileCol ? [mobileCol] : undefined,
          nameColumn: nameCol || undefined,
          refColumn: refCol || undefined,
          manualNumbers: sourceMode === "paste" ? manualText : undefined,
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: "Analysis failed", message: data.error });
        return;
      }
      setSummary(data.summary);
    } catch {
      toast({ type: "error", title: "Error", message: "Failed to analyze dataset." });
    } finally {
      setChecking(false);
    }
  };

  const startJob = async () => {
    setStarting(true);
    try {
      const res = await fetch("/api/bulk/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: jobName || undefined,
          fileId: sourceMode === "file" ? uploadData?.fileId : undefined,
          sheetName: selectedSheet || undefined,
          mobileColumns: mobileCol ? [mobileCol] : undefined,
          nameColumn: nameCol || undefined,
          refColumn: refCol || undefined,
          manualNumbers: sourceMode === "paste" ? manualText : undefined,
          concurrency,
          approvedBudget: summary?.uniqueToLookup ?? 0,
          forceRefresh,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: "Could not start job", message: data.error });
        return;
      }
      setLiveProgress({
        jobId: data.jobId,
        jobCode: data.jobCode,
        status: "QUEUED",
        totalRecords: data.summary.totalRecords,
        processedRecords: 0,
        successRecords: 0,
        failedRecords: 0,
        pendingRecords: data.summary.uniqueToLookup + data.summary.cachedRecords,
        invalidRecords: data.summary.invalidRecords,
        duplicateRecords: data.summary.duplicateRecords,
        cachedRecords: data.summary.cachedRecords,
        progressPct: 0,
        speedPerSec: 0,
        etaSeconds: null,
      });
      toast({ type: "info", title: "Job started", message: `Processing ${data.jobCode} in background.` });
    } catch {
      toast({ type: "error", title: "Error", message: "Failed to launch bulk job." });
    } finally {
      setStarting(false);
    }
  };

  const jobAction = async (action: "PAUSE" | "RESUME" | "CANCEL") => {
    if (!liveProgress) return;
    await fetch(`/api/jobs/${liveProgress.jobId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setLiveProgress((p) => (p ? { ...p, status: action === "PAUSE" ? "PAUSED" : action === "CANCEL" ? "CANCELLED" : "PROCESSING" } : p));
  };

  const handleRetryAllFailed = async () => {
    if (!liveProgress || bulkRetrying) return;
    const countToRetry = liveProgress.failedRecords;
    if (countToRetry === 0) {
      toast({ type: "info", title: "No failed records available to retry." });
      setRetryConfirmOpen(false);
      return;
    }

    setRetryConfirmOpen(false);
    setBulkRetrying(true);
    toast({
      type: "info",
      title: "Retry process started.",
      message: `Retrying ${countToRetry} failed record(s). Successfully verified records remain untouched.`,
    });

    try {
      const res = await fetch(`/api/jobs/${liveProgress.jobId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "all" }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          type: "error",
          title: data.error || "No failed records available to retry.",
        });
        return;
      }

      if (data.progress) {
        setLiveProgress(data.progress as LiveProgress);
      }
      await fetchJobResults(liveProgress.jobId, resultsPage, statusFilter);
      toast({
        type: data.failedAgainCount === 0 ? "success" : "info",
        title: `Bulk retry completed successfully. ${data.succeededCount} records verified, ${data.failedAgainCount} records still failed.`,
        message: data.lastErrorMessage ? `Reason: ${data.lastErrorMessage}` : undefined,
      });
    } catch {
      toast({ type: "error", title: "Retry request failed. Please try again." });
    } finally {
      setBulkRetrying(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Bulk Mobile Verification"
        description="Automated spreadsheet cleaning, deduplication, background processing, and real-time progress tracking."
        actions={
          <a href="/api/reports/sample">
            <Button variant="outline" size="sm">
              <Download className="w-4 h-4" />
              Sample Excel Template
            </Button>
          </a>
        }
      />

      {liveProgress ? (
        <Card className="p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-[var(--text-secondary)]">Background Verification Job</p>
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">{liveProgress.jobCode}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={getStatusBadgeClass(liveProgress.status)}>{liveProgress.status}</Badge>
              {liveProgress.status === "PROCESSING" && (
                <Button variant="outline" size="sm" onClick={() => void jobAction("PAUSE")}>
                  <Pause className="w-3.5 h-3.5" /> Pause
                </Button>
              )}
              {liveProgress.status === "PAUSED" && (
                <Button size="sm" onClick={() => void jobAction("RESUME")}>
                  <Play className="w-3.5 h-3.5" /> Resume
                </Button>
              )}
              {["PROCESSING", "PAUSED", "QUEUED"].includes(liveProgress.status) && (
                <Button variant="danger" size="sm" onClick={() => void jobAction("CANCEL")}>
                  <XCircle className="w-3.5 h-3.5" /> Cancel
                </Button>
              )}
              <Link href="/jobs">
                <Button variant="secondary" size="sm">
                  View All Jobs <ArrowRight className="w-3.5 h-3.5" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Progress Bar */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="font-medium text-[var(--text-primary)]">
                Progress: {liveProgress.progressPct}%
              </span>
              <span className="text-[var(--text-secondary)]">
                {liveProgress.speedPerSec > 0 ? `${liveProgress.speedPerSec} rec/s` : "Initializing…"}
                {liveProgress.etaSeconds !== null ? ` · ETA ${formatDuration(liveProgress.etaSeconds * 1000)}` : ""}
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  liveProgress.status === "COMPLETED" ? "bg-[#16A34A]" : "bg-[#2563EB]"
                }`}
                style={{ width: `${liveProgress.progressPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {[
              { label: "Total", value: liveProgress.totalRecords, filter: "" },
              { label: "Processed", value: liveProgress.processedRecords, filter: null },
              { label: "Successful", value: liveProgress.successRecords, color: "text-emerald-600", filter: "SUCCESS" },
              { label: "Failed", value: liveProgress.failedRecords, color: "text-red-600", filter: "FAILED" },
              { label: "Pending", value: liveProgress.pendingRecords, color: "text-blue-600", filter: "PENDING" },
              { label: "Invalid", value: liveProgress.invalidRecords, color: "text-amber-600", filter: "INVALID" },
              { label: "Duplicates", value: liveProgress.duplicateRecords, color: "text-slate-600", filter: "DUPLICATE" },
            ].map((m) => {
              const isClickable = m.filter !== null;
              const isActive = m.filter !== null && statusFilter === m.filter;
              return (
                <button
                  key={m.label}
                  type="button"
                  disabled={!isClickable}
                  onClick={() => {
                    if (m.filter === null) return;
                    setStatusFilter(m.filter);
                    setResultsPage(1);
                  }}
                  className={`rounded-xl border p-3 text-center transition-all ${
                    isClickable ? "cursor-pointer hover:border-[#2563EB]/60" : "cursor-default"
                  } ${
                    isActive
                      ? "border-[#2563EB] bg-blue-50/60 dark:bg-blue-950/30 ring-2 ring-blue-500/20"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface)]"
                  }`}
                >
                  <p className="text-[11px] text-[var(--text-secondary)]">{m.label}</p>
                  <p className={`text-lg font-bold mt-0.5 ${m.color || "text-[var(--text-primary)]"}`}>
                    {formatNumber(m.value)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Ultra-simple Retry Failed Banner (shown ONLY when failed records exist) */}
          {liveProgress.failedRecords > 0 && (
            <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/80 dark:bg-red-950/30 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-red-800 dark:text-red-200">
                  {formatNumber(liveProgress.failedRecords)} failed record(s) found
                </p>
                <p className="text-xs text-red-700/90 dark:text-red-300/90 mt-0.5">
                  Only failed records will be retried. Successful records will not be affected.
                </p>
              </div>
              <Button
                variant="danger"
                size="sm"
                loading={bulkRetrying}
                disabled={bulkRetrying}
                onClick={() => void handleRetryAllFailed()}
                className="shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                {bulkRetrying
                  ? "Retrying Failed…"
                  : `Retry Failed (${formatNumber(liveProgress.failedRecords)})`}
              </Button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <StatusDownloadMenu
              jobId={liveProgress.jobId}
              counts={{
                total: liveProgress.totalRecords,
                success: liveProgress.successRecords,
                failed: liveProgress.failedRecords,
                pending: liveProgress.pendingRecords,
                invalid: liveProgress.invalidRecords,
                duplicate: liveProgress.duplicateRecords,
              }}
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLiveProgress(null);
                setSummary(null);
                setUploadData(null);
                setManualText("");
                setResultItems([]);
                setJobReports([]);
                setStatusFilter("");
                setResultsPage(1);
              }}
            >
              <RotateCcw className="w-4 h-4" />
              Start New Batch
            </Button>
            {liveProgress.processedRecords > 0 && (
              <span className="ml-auto text-xs font-medium text-[var(--text-secondary)]">
                Success Rate:{" "}
                <strong className="text-emerald-600">
                  {Math.round((liveProgress.successRecords / Math.max(1, liveProgress.processedRecords)) * 100)}%
                </strong>
              </span>
            )}
          </div>

          {/* Full Inline Verification Results Table */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Full Verification Results ({formatNumber(resultsTotal)})
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Detailed operator, circle, format validation, and timestamp for every number in this batch.
                </p>
              </div>
              <Select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setResultsPage(1);
                }}
                className="sm:w-44 h-9 text-xs"
              >
                <option value="">All Statuses</option>
                <option value="SUCCESS">Success</option>
                <option value="CACHED">Cached</option>
                <option value="FAILED">Failed</option>
                <option value="INVALID">Invalid</option>
                <option value="DUPLICATE">Duplicate</option>
                <option value="PENDING">Pending</option>
              </Select>
            </div>

            <div className="rounded-xl border border-[var(--border-subtle)] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--bg-surface-muted)] text-left text-[var(--text-secondary)]">
                    <tr>
                      <th className="px-3 py-2.5 font-medium">#</th>
                      <th className="px-3 py-2.5 font-medium">Customer / Ref</th>
                      <th className="px-3 py-2.5 font-medium">Original Number</th>
                      <th className="px-3 py-2.5 font-medium">Normalized</th>
                      <th className="px-3 py-2.5 font-medium">Operator</th>
                      <th className="px-3 py-2.5 font-medium">Telecom Circle</th>
                      <th className="px-3 py-2.5 font-medium">MNP</th>
                      <th className="px-3 py-2.5 font-medium">Format</th>
                      <th className="px-3 py-2.5 font-medium">Status</th>
                      <th className="px-3 py-2.5 font-medium">Time</th>
                      <th className="px-3 py-2.5 font-medium">Verified At</th>
                      <th className="px-3 py-2.5 font-medium text-right">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {loadingItems && resultItems.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                          Loading verification details…
                        </td>
                      </tr>
                    ) : resultItems.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="px-4 py-8 text-center text-[var(--text-secondary)]">
                          No matching records found.
                        </td>
                      </tr>
                    ) : (
                      resultItems.map((it) => (
                        <tr key={it.id} className="hover:bg-[var(--bg-surface-muted)]/40">
                          <td className="px-3 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                            {it.row_number}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <p className="font-medium text-[var(--text-primary)]">
                              {it.customer_name || "—"}
                            </p>
                            {it.customer_ref && (
                              <p className="text-[10px] font-mono text-[var(--text-secondary)]">
                                {it.customer_ref}
                              </p>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-mono text-[var(--text-secondary)] whitespace-nowrap">
                            {it.original_number}
                          </td>
                          <td className="px-3 py-2.5 font-mono font-medium text-[var(--text-primary)] whitespace-nowrap">
                            {it.normalized_number ? formatIndianDisplay(it.normalized_number) : "—"}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {it.normalized_operator ? (
                              <div className="flex flex-col gap-0.5">
                                <Badge className={getOperatorBadgeClass(it.normalized_operator)}>
                                  {it.normalized_operator}
                                </Badge>
                                {it.raw_operator && it.raw_operator !== it.normalized_operator && (
                                  <span className="text-[10px] text-[var(--text-secondary)] pl-1">
                                    Raw: {it.raw_operator}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[var(--text-secondary)]">—</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-primary)] whitespace-nowrap">
                            {it.telecom_circle || "Not Available"}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                            {it.mnp_status || "Not Available"}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <span
                              className={
                                it.format_valid
                                  ? "text-emerald-600 font-medium"
                                  : "text-red-600 font-medium"
                              }
                            >
                              {it.format_valid ? "Valid" : "Invalid"}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="flex flex-col gap-0.5">
                              <Badge className={getStatusBadgeClass(it.status)}>
                                {it.is_cached ? "CACHED" : it.status}
                              </Badge>
                              {it.error_reason && (
                                <span className="text-[10px] text-red-600 max-w-[160px] truncate" title={it.error_reason}>
                                  {it.error_reason}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                            {it.processing_ms !== null ? formatDuration(it.processing_ms) : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                            {formatDateTime(it.verified_at)}
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={async () => {
                                  const txt = `${it.normalized_number || it.original_number} | ${it.normalized_operator || "Unknown"} | ${it.telecom_circle || "Not Available"} | ${it.status}`;
                                  await navigator.clipboard.writeText(txt);
                                  setCopiedId(it.id);
                                  setTimeout(() => setCopiedId(null), 1500);
                                }}
                                className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                                title="Copy row summary"
                              >
                                {copiedId === it.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setInspectItem(it)}
                                className="p-1.5 rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
                                title="View full details"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {resultsTotalPages > 1 && (
                <div className="px-4 py-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span>
                    Page {resultsPage} of {resultsTotalPages} ({formatNumber(resultsTotal)} rows)
                  </span>
                  <div className="flex gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={resultsPage <= 1}
                      onClick={() => setResultsPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="w-3.5 h-3.5" /> Prev
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={resultsPage >= resultsTotalPages}
                      onClick={() => setResultsPage((p) => p + 1)}
                    >
                      Next <ChevronRight className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <Modal
            open={retryConfirmOpen}
            onClose={() => setRetryConfirmOpen(false)}
            title="Retry Failed Verifications?"
            description={`You are about to retry ${liveProgress.failedRecords} failed records. Successfully verified records will not be affected.`}
          >
            <div className="space-y-4 text-xs text-[var(--text-secondary)]">
              <p>
                All failed records in this batch will be retried through your active provider and updated in-place (no duplicate rows created).
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" onClick={() => setRetryConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleRetryAllFailed()}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry Failed Records
                </Button>
              </div>
            </div>
          </Modal>

          <Modal
            open={Boolean(inspectItem)}
            onClose={() => setInspectItem(null)}
            title={
              inspectItem?.normalized_number
                ? formatIndianDisplay(inspectItem.normalized_number)
                : inspectItem?.original_number || "Record Details"
            }
            description={inspectItem ? `Row #${inspectItem.row_number} · ${inspectItem.lookup_mode || "DEMO"} Mode` : undefined}
          >
            {inspectItem && (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[var(--text-secondary)]">Current Operator</p>
                    <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {inspectItem.normalized_operator || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Raw Provider Operator</p>
                    <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {inspectItem.raw_operator || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Telecom Circle</p>
                    <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {inspectItem.telecom_circle || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">MNP Status</p>
                    <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {inspectItem.mnp_status || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Verification Status</p>
                    <div className="mt-0.5">
                      <Badge className={getStatusBadgeClass(inspectItem.status)}>
                        {inspectItem.is_cached ? "CACHED" : inspectItem.status}
                      </Badge>
                    </div>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">API Provider</p>
                    <p className="font-semibold text-[var(--text-primary)] mt-0.5">
                      {inspectItem.provider_name || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Original Input</p>
                    <p className="font-mono text-[var(--text-primary)] mt-0.5">
                      {inspectItem.original_number}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Processing Time</p>
                    <p className="text-[var(--text-primary)] mt-0.5">
                      {formatDuration(inspectItem.processing_ms)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Customer Name</p>
                    <p className="text-[var(--text-primary)] mt-0.5">
                      {inspectItem.customer_name || "Not Available"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Customer Ref</p>
                    <p className="font-mono text-[var(--text-primary)] mt-0.5">
                      {inspectItem.customer_ref || "Not Available"}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="text-[var(--text-secondary)]">Verified Timestamp</p>
                    <p className="text-[var(--text-primary)] mt-0.5">
                      {formatDateTime(inspectItem.verified_at)}
                    </p>
                  </div>
                  {inspectItem.error_reason && (
                    <div className="col-span-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-2.5 text-red-700 dark:text-red-300">
                      <p className="font-semibold">Error / Reason</p>
                      <p className="mt-0.5">{inspectItem.error_reason}</p>
                    </div>
                  )}
                </div>

                {inspectItem.original_data_json && (
                  <div className="pt-3 border-t border-[var(--border-subtle)]">
                    <p className="font-semibold text-[var(--text-primary)] mb-2">Original Uploaded Row Data</p>
                    <pre className="rounded-lg bg-[var(--bg-surface-muted)] p-3 font-mono text-[11px] overflow-x-auto">
                      {JSON.stringify(JSON.parse(inspectItem.original_data_json), null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </Modal>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Source Selector */}
          <Card className="p-5 sm:p-6">
            <div className="flex rounded-lg bg-[var(--bg-surface-muted)] p-1 max-w-sm mb-5">
              <button
                type="button"
                onClick={() => { setSourceMode("file"); setSummary(null); }}
                className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                  sourceMode === "file"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <Upload className="w-3.5 h-3.5" /> Upload File
              </button>
              <button
                type="button"
                onClick={() => { setSourceMode("paste"); setSummary(null); }}
                className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-md text-xs font-semibold cursor-pointer ${
                  sourceMode === "paste"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm"
                    : "text-[var(--text-secondary)]"
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5" /> Paste Numbers
              </button>
            </div>

            {sourceMode === "file" ? (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileUpload(f);
                  }}
                />
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) void handleFileUpload(f);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-8 sm:p-10 text-center cursor-pointer transition-colors ${
                    dragActive
                      ? "border-[#2563EB] bg-blue-50/50 dark:bg-blue-950/30"
                      : "border-[var(--border-subtle)] hover:border-[#2563EB]"
                  }`}
                >
                  <FileSpreadsheet className="w-10 h-10 text-[#2563EB] mx-auto mb-3" />
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    {uploading ? "Uploading and scanning file…" : "Drag & drop Excel, CSV, or TXT file here"}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-1">
                    Or click to browse (supports .xlsx, .xls, .csv, .txt up to 25 MB)
                  </p>
                </div>

                {uploadData && (
                  <div className="mt-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface-muted)] px-4 py-3 text-xs">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        <span className="font-semibold text-[var(--text-primary)]">{uploadData.originalName}</span>
                        <span className="text-[var(--text-secondary)]">
                          ({formatBytes(uploadData.sizeBytes)} · {formatNumber(uploadData.totalRows)} rows)
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {uploadData.sheetNames.length > 1 && (
                        <div>
                          <label className="block text-xs font-medium mb-1">Worksheet</label>
                          <Select value={selectedSheet} onChange={(e) => setSelectedSheet(e.target.value)}>
                            {uploadData.sheetNames.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </Select>
                        </div>
                      )}
                      <div>
                        <label className="block text-xs font-medium mb-1">Mobile Number Column *</label>
                        <Select value={mobileCol} onChange={(e) => setMobileCol(e.target.value)}>
                          {uploadData.headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Customer Name Column</label>
                        <Select value={nameCol} onChange={(e) => setNameCol(e.target.value)}>
                          <option value="">None</option>
                          {uploadData.headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1">Customer Reference Column</label>
                        <Select value={refCol} onChange={(e) => setRefCol(e.target.value)}>
                          <option value="">None</option>
                          {uploadData.headers.map((h) => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </Select>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                  Paste Indian Mobile Numbers (one per line, comma, or semicolon separated)
                </label>
                <textarea
                  value={manualText}
                  onChange={(e) => setManualText(e.target.value)}
                  rows={7}
                  placeholder={"+91 98765 43210\n9123456789\n09988776655\n8765432109"}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 font-mono text-sm focus:border-[#2563EB] focus:outline-none"
                />
              </div>
            )}

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Batch / Job Name</label>
                <Input
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  placeholder="e.g. December Leads Batch"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Parallel Workers</label>
                <Select value={String(concurrency)} onChange={(e) => setConcurrency(Number(e.target.value))}>
                  <option value="1">1 (Sequential)</option>
                  <option value="3">3 (Balanced)</option>
                  <option value="5">5 (Fast)</option>
                  <option value="8">8 (High Throughput)</option>
                </Select>
              </div>
              <div className="flex items-end pb-2">
                <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={forceRefresh}
                    onChange={(e) => setForceRefresh(e.target.checked)}
                    className="accent-[#2563EB]"
                  />
                  Force refresh cached numbers
                </label>
              </div>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                variant="primary"
                loading={checking}
                onClick={() => void runPreviewCleaning()}
                disabled={sourceMode === "file" ? !uploadData : !manualText.trim()}
              >
                <CheckCircle2 className="w-4 h-4" />
                Analyze & Clean Data
              </Button>
            </div>
          </Card>

          {/* Cleaning Summary & Approval */}
          {summary && (
            <Card className="p-6 border-blue-200 dark:border-blue-900">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                <div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    Data Cleaning & Budget Summary
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Review cleaned counts before approving automated background verification.
                  </p>
                </div>
                <Badge className={summary.estimatedMode === "DEMO" ? getStatusBadgeClass("DEMO") : getStatusBadgeClass("SUCCESS")}>
                  {summary.estimatedMode === "DEMO" ? "Demo Mode" : "Live API"}
                </Badge>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 mb-5">
                {[
                  { label: "Total Records", value: summary.totalRecords },
                  { label: "Valid Format", value: summary.validRecords, color: "text-emerald-600" },
                  { label: "Invalid Format", value: summary.invalidRecords, color: "text-red-600" },
                  { label: "Duplicates", value: summary.duplicateRecords, color: "text-amber-600" },
                  { label: "Empty Rows", value: summary.emptyRecords },
                  { label: "Cached Reused", value: summary.cachedRecords, color: "text-blue-600" },
                  { label: "New API Lookups", value: summary.uniqueToLookup, color: "text-[#2563EB]" },
                ].map((c) => (
                  <div key={c.label} className="rounded-lg border border-[var(--border-subtle)] p-3">
                    <p className="text-[11px] text-[var(--text-secondary)]">{c.label}</p>
                    <p className={`text-lg font-bold mt-0.5 ${c.color || "text-[var(--text-primary)]"}`}>
                      {formatNumber(c.value)}
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => void startJob()} loading={starting}>
                  <Play className="w-4 h-4" />
                  Approve Budget & Start Verification
                </Button>
                <span className="text-xs text-[var(--text-secondary)]">
                  Processing continues in the background even if you close this tab.
                </span>
              </div>
            </Card>
          )}
        </div>
      )}
    </AppShell>
  );
}
