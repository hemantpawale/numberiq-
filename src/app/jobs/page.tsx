"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Play, Pause, XCircle, RotateCcw, Eye, Upload, Download } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Modal, PageHeader, Skeleton } from "@/components/ui/primitives";
import { StatusDownloadMenu } from "@/components/status-download-menu";
import {
  formatDateTime,
  formatIndianDisplay,
  formatNumber,
  getOperatorBadgeClass,
  getStatusBadgeClass,
} from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function JobsPage() {
  const { toast } = useToast();
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["verification-jobs"],
    queryFn: async () => {
      const res = await fetch("/api/bulk/jobs", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load jobs");
      return res.json();
    },
    refetchInterval: 5000,
  });

  const { data: detailData, refetch: refetchDetail } = useQuery({
    queryKey: ["job-detail", selectedJobId],
    queryFn: async () => {
      const res = await fetch(`/api/jobs/${selectedJobId}?pageSize=50`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load job details");
      return res.json();
    },
    enabled: Boolean(selectedJobId),
  });

  const handleRetryAllFailed = async (jobId: string, failedCount: number) => {
    if (retryingJobId || failedCount <= 0) return;
    setRetryingJobId(jobId);
    toast({
      type: "info",
      title: "Retry process started.",
      message: `Retrying ${failedCount} failed record(s). Successful records remain untouched.`,
    });
    try {
      const res = await fetch(`/api/jobs/${jobId}/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "all" }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: d.error || "No failed records available to retry." });
        return;
      }
      toast({
        type: d.failedAgainCount === 0 ? "success" : "info",
        title: `Bulk retry completed successfully. ${d.succeededCount} records verified, ${d.failedAgainCount} records still failed.`,
      });
      void refetch();
      if (selectedJobId === jobId) {
        void refetchDetail();
      }
    } catch {
      toast({ type: "error", title: "Retry request failed. Please try again." });
    } finally {
      setRetryingJobId(null);
    }
  };

  const handleAction = async (id: string, action: "PAUSE" | "RESUME" | "CANCEL" | "RETRY_FAILED") => {
    const res = await fetch(`/api/jobs/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      toast({ type: "success", title: `Job ${action.toLowerCase().replace("_", " ")} requested` });
      void refetch();
    } else {
      const err = await res.json().catch(() => ({}));
      toast({ type: "error", title: "Action failed", message: err.error });
    }
  };

  const jobs = (data?.jobs || []) as Record<string, unknown>[];

  return (
    <AppShell>
      <PageHeader
        title="Verification Jobs"
        description="Monitor background bulk jobs, pause/resume execution, retry failed records, and download reports."
        actions={
          <Link href="/bulk">
            <Button size="sm">
              <Upload className="w-4 h-4" />
              New Bulk Job
            </Button>
          </Link>
        }
      />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-6 space-y-3">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}
          </div>
        ) : jobs.length === 0 ? (
          <EmptyState
            icon={<Upload className="w-6 h-6" />}
            title="No verification jobs yet"
            description="Upload an Excel, CSV, or TXT file in Bulk Verification to start an automated batch."
            action={
              <Link href="/bulk">
                <Button size="sm">Go to Bulk Verification</Button>
              </Link>
            }
          />
        ) : (
          <>
          {/* Mobile APK-Style Job Cards */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {jobs.map((j) => {
              const id = String(j.id);
              const total = Math.max(1, Number(j.total_records || 0));
              const processed = Number(j.processed_records || 0);
              const valid = Number(j.valid_records || 0) - Number(j.duplicate_records || 0);
              const pct = j.status === "COMPLETED" ? 100 : Math.min(99, Math.round((processed / Math.max(1, valid || total)) * 100));
              return (
                <div key={id} className="p-4 space-y-2.5 active:bg-[var(--bg-surface-muted)]/50">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{String(j.name)}</p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)]">{String(j.job_code)} · {formatDateTime(String(j.created_at))}</p>
                    </div>
                    <Badge className={getStatusBadgeClass(String(j.status))}>{String(j.status)}</Badge>
                  </div>
                  <div>
                    <div className="flex justify-between text-[11px] mb-1">
                      <span className="font-medium text-[var(--text-primary)]">{pct}%</span>
                      <span className="text-[var(--text-secondary)]">{formatNumber(processed)} / {formatNumber(Math.max(0, valid))}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                      <div className={`h-full ${j.status === "COMPLETED" ? "bg-[#16A34A]" : "bg-[#2563EB]"}`} style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      <span className="text-emerald-600 font-semibold">{Number(j.success_records || 0)} ok</span> ·{" "}
                      <span className="text-red-600 font-semibold">{Number(j.failed_records || 0)} fail</span>
                    </p>
                    <div className="flex items-center gap-1.5">
                      <Button variant="outline" size="sm" onClick={() => setSelectedJobId(id)}>
                        <Eye className="w-3.5 h-3.5" /> Details
                      </Button>
                      {j.status === "PROCESSING" && (
                        <Button variant="outline" size="sm" onClick={() => void handleAction(id, "PAUSE")}>
                          <Pause className="w-3.5 h-3.5" />
                        </Button>
                      )}
                      {j.status === "PAUSED" && (
                        <Button variant="outline" size="sm" onClick={() => void handleAction(id, "RESUME")}>
                          <Play className="w-3.5 h-3.5 text-emerald-600" />
                        </Button>
                      )}
                      {Number(j.failed_records || 0) > 0 && (
                        <Button
                          variant="danger"
                          size="sm"
                          loading={retryingJobId === id}
                          disabled={Boolean(retryingJobId)}
                          onClick={() => void handleRetryAllFailed(id, Number(j.failed_records || 0))}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Retry Failed ({Number(j.failed_records || 0)})
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Job</th>
                  <th className="px-4 py-3 font-medium">Mode</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Progress</th>
                  <th className="px-4 py-3 font-medium">Counts</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {jobs.map((j) => {
                  const id = String(j.id);
                  const total = Math.max(1, Number(j.total_records || 0));
                  const processed = Number(j.processed_records || 0);
                  const valid = Number(j.valid_records || 0) - Number(j.duplicate_records || 0);
                  const pct = j.status === "COMPLETED" ? 100 : Math.min(99, Math.round((processed / Math.max(1, valid || total)) * 100));
                  return (
                    <tr key={id} className="hover:bg-[var(--bg-surface-muted)]/40">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[var(--text-primary)]">{String(j.name)}</p>
                        <p className="text-[11px] font-mono text-[var(--text-secondary)]">{String(j.job_code)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge className={j.lookup_mode === "DEMO" ? getStatusBadgeClass("DEMO") : getStatusBadgeClass("SUCCESS")}>
                          {String(j.lookup_mode)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge className={getStatusBadgeClass(String(j.status))}>{String(j.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 min-w-[140px]">
                        <div className="flex justify-between text-[11px] mb-1">
                          <span>{pct}%</span>
                          <span className="text-[var(--text-secondary)]">{formatNumber(processed)} / {formatNumber(Math.max(0, valid))}</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                          <div className="h-full bg-[#2563EB]" style={{ width: `${pct}%` }} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                        <span className="text-emerald-600 font-medium">{Number(j.success_records || 0)} ok</span> ·{" "}
                        <span className="text-red-600 font-medium">{Number(j.failed_records || 0)} fail</span> ·{" "}
                        <span className="text-amber-600">{Number(j.invalid_records || 0)} inv</span>
                      </td>
                      <td className="px-4 py-3 text-xs text-[var(--text-secondary)] whitespace-nowrap">
                        {formatDateTime(String(j.created_at))}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setSelectedJobId(id)} title="Inspect items">
                            <Eye className="w-3.5 h-3.5" />
                          </Button>
                          {j.status === "PROCESSING" && (
                            <Button variant="ghost" size="sm" onClick={() => void handleAction(id, "PAUSE")} title="Pause">
                              <Pause className="w-3.5 h-3.5" />
                            </Button>
                          )}
                          {j.status === "PAUSED" && (
                            <Button variant="ghost" size="sm" onClick={() => void handleAction(id, "RESUME")} title="Resume">
                              <Play className="w-3.5 h-3.5 text-emerald-600" />
                            </Button>
                          )}
                          {Number(j.failed_records || 0) > 0 && (
                            <Button
                              variant="danger"
                              size="sm"
                              loading={retryingJobId === id}
                              disabled={Boolean(retryingJobId)}
                              onClick={() => void handleRetryAllFailed(id, Number(j.failed_records || 0))}
                              title="Only failed records will be retried"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              Retry Failed ({Number(j.failed_records || 0)})
                            </Button>
                          )}
                          {["PROCESSING", "PAUSED", "QUEUED"].includes(String(j.status)) && (
                            <Button variant="ghost" size="sm" onClick={() => void handleAction(id, "CANCEL")} title="Cancel">
                              <XCircle className="w-3.5 h-3.5 text-red-600" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <Modal
        open={Boolean(selectedJobId)}
        onClose={() => setSelectedJobId(null)}
        title={detailData?.job?.name ? `${String(detailData.job.name)}` : "Job Details"}
        description={detailData?.job?.job_code ? `Job Code: ${String(detailData.job.job_code)}` : undefined}
      >
        <div className="space-y-4">
          {detailData?.job && selectedJobId && (
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                {Number(detailData.job.failed_records || 0) > 0 && (
                  <Button
                    variant="danger"
                    size="sm"
                    loading={retryingJobId === selectedJobId}
                    disabled={Boolean(retryingJobId)}
                    onClick={() =>
                      void handleRetryAllFailed(
                        selectedJobId,
                        Number(detailData.job.failed_records || 0)
                      )
                    }
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Retry Failed ({Number(detailData.job.failed_records || 0)})
                  </Button>
                )}
                <StatusDownloadMenu
                  jobId={selectedJobId}
                  counts={{
                    total: Number(detailData.job.total_records || 0),
                    success: Number(detailData.job.success_records || 0),
                    failed: Number(detailData.job.failed_records || 0),
                    pending: Number(detailData.job.pending_records || 0),
                    invalid: Number(detailData.job.invalid_records || 0),
                    duplicate: Number(detailData.job.duplicate_records || 0),
                  }}
                />
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Export: <strong>Sr. No., Company Name, Mobile No., Operator</strong>
              </p>
            </div>
          )}

          <div className="border border-[var(--border-subtle)] rounded-lg overflow-hidden max-h-80 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--bg-surface-muted)] sticky top-0 text-left">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Number</th>
                  <th className="px-3 py-2">Operator</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {(detailData?.items || []).map((it: Record<string, unknown>) => (
                  <tr key={String(it.id)}>
                    <td className="px-3 py-2 text-[var(--text-secondary)]">{String(it.row_number)}</td>
                    <td className="px-3 py-2 font-mono">
                      {it.normalized_number ? formatIndianDisplay(String(it.normalized_number)) : String(it.original_number)}
                    </td>
                    <td className="px-3 py-2">
                      {it.normalized_operator ? (
                        <Badge className={getOperatorBadgeClass(String(it.normalized_operator))}>
                          {String(it.normalized_operator)}
                        </Badge>
                      ) : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <Badge className={getStatusBadgeClass(String(it.status))}>{String(it.status)}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Modal>
    </AppShell>
  );
}
