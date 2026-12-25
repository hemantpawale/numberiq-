"use client";

import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Plus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, EmptyState, Input, Modal, PageHeader, Select } from "@/components/ui/primitives";
import { formatBytes, formatDateTime, formatNumber } from "@/lib/utils";
import { useToast } from "@/components/providers";

export default function ReportsPage() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [form, setForm] = useState({
    name: "Verification Summary Report",
    reportType: "VERIFICATION_SUMMARY",
    format: "XLSX",
  });

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["reports-list"],
    queryFn: async () => {
      const res = await fetch("/api/reports", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerating(true);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const d = await res.json();
      if (res.ok) {
        toast({ type: "success", title: "Report generated", message: `${d.report.rowCount} rows exported.` });
        setOpen(false);
        void refetch();
      } else {
        toast({ type: "error", title: "Export failed", message: d.error });
      }
    } finally {
      setGenerating(false);
    }
  };

  const reports = (data?.reports || []) as Record<string, unknown>[];

  return (
    <AppShell>
      <PageHeader
        title="Reports & Exports"
        description="Generate formula-safe Excel, CSV, and JSON reports with full audit traceability."
        actions={
          <>
            <a href="/api/reports/sample">
              <Button variant="outline" size="sm">
                <Download className="w-4 h-4" /> Sample Template
              </Button>
            </a>
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="w-4 h-4" /> Generate Report
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading reports…</div>
        ) : reports.length === 0 ? (
          <EmptyState
            icon={<FileSpreadsheet className="w-6 h-6" />}
            title="No generated reports yet"
            description="Generate a summary report or complete a bulk verification job to export results."
            action={<Button size="sm" onClick={() => setOpen(true)}>Generate First Report</Button>}
          />
        ) : (
          <>
          {/* Mobile APK Report Cards */}
          <div className="md:hidden divide-y divide-[var(--border-subtle)]">
            {reports.map((r) => (
              <div key={String(r.id)} className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-semibold text-[var(--text-primary)] truncate">{String(r.name)}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">{String(r.format)}</Badge>
                    <span className="text-[11px] text-[var(--text-secondary)]">{formatNumber(Number(r.row_count || 0))} rows · {formatBytes(Number(r.size_bytes || 0))}</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">{formatDateTime(String(r.created_at))}</p>
                </div>
                <a href={`/api/reports/${String(r.id)}/download`} className="shrink-0">
                  <Button variant="outline" size="sm">
                    <Download className="w-4 h-4" />
                  </Button>
                </a>
              </div>
            ))}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-[var(--bg-surface-muted)] text-left text-xs text-[var(--text-secondary)]">
                <tr>
                  <th className="px-4 py-3 font-medium">Report Name</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Format</th>
                  <th className="px-4 py-3 font-medium">Rows</th>
                  <th className="px-4 py-3 font-medium">Size</th>
                  <th className="px-4 py-3 font-medium">Generated</th>
                  <th className="px-4 py-3 font-medium text-right">Download</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {reports.map((r) => (
                  <tr key={String(r.id)} className="hover:bg-[var(--bg-surface-muted)]/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-[var(--text-primary)]">{String(r.name)}</p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)]">{String(r.report_code)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{String(r.report_type).replace(/_/g, " ")}</td>
                    <td className="px-4 py-3"><Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">{String(r.format)}</Badge></td>
                    <td className="px-4 py-3 text-xs">{formatNumber(Number(r.row_count || 0))}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{formatBytes(Number(r.size_bytes || 0))}</td>
                    <td className="px-4 py-3 text-xs text-[var(--text-secondary)]">{formatDateTime(String(r.created_at))}</td>
                    <td className="px-4 py-3 text-right">
                      <a href={`/api/reports/${String(r.id)}/download`}>
                        <Button variant="outline" size="sm">
                          <Download className="w-3.5 h-3.5" /> Download
                        </Button>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title="Generate Report">
        <form onSubmit={handleGenerate} className="space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1">Report Name</label>
            <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Report Type</label>
            <Select value={form.reportType} onChange={(e) => setForm({ ...form, reportType: e.target.value })}>
              <option value="VERIFICATION_SUMMARY">Verification Summary Report</option>
              <option value="OPERATOR_REPORT">Mobile Operator Report</option>
              <option value="CIRCLE_REPORT">Telecom Circle Report</option>
              <option value="FAILED_LOOKUPS">Failed Lookups Report</option>
              <option value="INVALID_NUMBERS">Invalid Numbers Report</option>
            </Select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Export Format</label>
            <Select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
              <option value="XLSX">Excel (.xlsx)</option>
              <option value="CSV">CSV (.csv)</option>
              <option value="JSON">JSON (.json)</option>
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" loading={generating}>Generate</Button>
          </div>
        </form>
      </Modal>
    </AppShell>
  );
}
