"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FolderArchive, SlidersHorizontal } from "lucide-react";
import { Button, Modal } from "@/components/ui/primitives";
import { useToast } from "@/components/providers";
import { formatNumber } from "@/lib/utils";

export interface StatusCounts {
  total: number;
  success: number;
  failed: number;
  pending: number;
  invalid: number;
  duplicate: number;
}

type StatusKey = "SUCCESS" | "FAILED" | "PENDING" | "INVALID" | "DUPLICATE";

const STATUS_META: { key: StatusKey; label: string; countField: keyof StatusCounts }[] = [
  { key: "SUCCESS", label: "Successful Records", countField: "success" },
  { key: "FAILED", label: "Failed Records", countField: "failed" },
  { key: "PENDING", label: "Pending Records", countField: "pending" },
  { key: "INVALID", label: "Invalid Records", countField: "invalid" },
  { key: "DUPLICATE", label: "Duplicate Records", countField: "duplicate" },
];

function extractFilenameFromHeader(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="?([^"]+)"?/i);
  return match?.[1] || fallback;
}

export function StatusDownloadMenu({
  jobId,
  counts,
  disabled = false,
}: {
  jobId: string;
  counts: StatusCounts;
  disabled?: boolean;
}) {
  const { toast } = useToast();
  const menuRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [selected, setSelected] = useState<StatusKey[]>(["SUCCESS"]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", onDocClick);
    }
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const triggerDownload = async (statuses: string, mode: "combined" | "separate", fallbackName: string) => {
    setDownloading(true);
    try {
      const url = `/api/jobs/${encodeURIComponent(jobId)}/export?statuses=${encodeURIComponent(
        statuses
      )}&mode=${mode}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast({
          type: "error",
          title: "Download failed",
          message: errData.error || "Could not generate export file.",
        });
        return;
      }

      const blob = await res.blob();
      const filename = extractFilenameFromHeader(res.headers.get("Content-Disposition"), fallbackName);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);

      setOpen(false);
      setCustomOpen(false);
      toast({
        type: "success",
        title: "Download ready",
        message: `${filename} downloaded successfully.`,
      });
    } catch {
      toast({
        type: "error",
        title: "Network error",
        message: "Failed to download Excel file.",
      });
    } finally {
      setDownloading(false);
    }
  };

  const allAvailableKeys = STATUS_META.filter((m) => counts[m.countField] > 0).map((m) => m.key);
  const allSelected =
    allAvailableKeys.length > 0 && allAvailableKeys.every((k) => selected.includes(k));
  const selectedTotal = selected.reduce((sum, key) => {
    const meta = STATUS_META.find((m) => m.key === key);
    return sum + (meta ? counts[meta.countField] : 0);
  }, 0);

  const toggleKey = (key: StatusKey) => {
    setSelected((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelected([]);
    } else {
      setSelected(allAvailableKeys);
    }
  };

  return (
    <div ref={menuRef} className="relative inline-block">
      <Button
        size="sm"
        variant="primary"
        loading={downloading}
        disabled={disabled || counts.total === 0}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <Download className="w-4 h-4" />
        Download Excel
        <ChevronDown className="w-3.5 h-3.5 ml-0.5" />
      </Button>

      {open && (
        <div
          role="menu"
          className="absolute left-0 sm:right-0 sm:left-auto mt-2 w-64 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-40 py-1.5"
        >
          <button
            type="button"
            disabled={counts.total === 0 || downloading}
            onClick={() => void triggerDownload("ALL", "combined", "NumberIQ-All-Records.xlsx")}
            className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <span className="font-medium text-[var(--text-primary)]">All Records</span>
            <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
              {formatNumber(counts.total)}
            </span>
          </button>

          <div className="my-1 border-t border-[var(--border-subtle)]" />

          {STATUS_META.map((item) => {
            const c = counts[item.countField];
            return (
              <button
                key={item.key}
                type="button"
                disabled={c === 0 || downloading}
                onClick={() =>
                  void triggerDownload(
                    item.key,
                    "combined",
                    `NumberIQ-${item.key.toLowerCase()}.xlsx`
                  )
                }
                className="w-full px-3.5 py-2 text-left text-xs flex items-center justify-between hover:bg-[var(--bg-surface-muted)] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                <span className="text-[var(--text-primary)]">{item.label}</span>
                <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                  {formatNumber(c)}
                </span>
              </button>
            );
          })}

          <div className="my-1 border-t border-[var(--border-subtle)]" />

          <button
            type="button"
            disabled={counts.total === 0 || downloading}
            onClick={() => {
              setOpen(false);
              setSelected(allAvailableKeys);
              setCustomOpen(true);
            }}
            className="w-full px-3.5 py-2 text-left text-xs font-semibold text-[#2563EB] flex items-center gap-2 hover:bg-blue-50/70 dark:hover:bg-blue-950/30 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Custom Download
          </button>
        </div>
      )}

      <Modal
        open={customOpen}
        onClose={() => setCustomOpen(false)}
        title="Custom Excel Download"
        description="Select one or more statuses to export (strictly 4 columns: Sr. No., Company Name, Mobile No., Operator)."
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            <label className="flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold cursor-pointer hover:bg-[var(--bg-surface-muted)]/60">
              <span className="flex items-center gap-2.5">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                  className="accent-[#2563EB] rounded"
                />
                Select All Available
              </span>
              <span className="text-[var(--text-secondary)]">{formatNumber(counts.total)}</span>
            </label>

            {STATUS_META.map((item) => {
              const c = counts[item.countField];
              const isChecked = selected.includes(item.key);
              return (
                <label
                  key={item.key}
                  className={`flex items-center justify-between px-3.5 py-2.5 text-xs ${
                    c === 0
                      ? "opacity-45 cursor-not-allowed"
                      : "cursor-pointer hover:bg-[var(--bg-surface-muted)]/60"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      disabled={c === 0}
                      checked={isChecked && c > 0}
                      onChange={() => toggleKey(item.key)}
                      className="accent-[#2563EB] rounded"
                    />
                    {item.label.replace(" Records", "")}
                  </span>
                  <span className="rounded-full bg-[var(--bg-surface-muted)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                    {formatNumber(c)}
                  </span>
                </label>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <Button
              variant="primary"
              size="sm"
              loading={downloading}
              disabled={selected.length === 0 || selectedTotal === 0}
              onClick={() =>
                void triggerDownload(
                  selected.join(","),
                  "combined",
                  "NumberIQ-Custom-Results.xlsx"
                )
              }
            >
              <FileSpreadsheet className="w-4 h-4" />
              Combined Excel File
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={downloading}
              disabled={selected.length === 0 || selectedTotal === 0}
              onClick={() =>
                void triggerDownload(
                  selected.join(","),
                  "separate",
                  selected.length > 1
                    ? "NumberIQ-Status-Wise-Results.zip"
                    : "NumberIQ-Custom-Results.xlsx"
                )
              }
            >
              <FolderArchive className="w-4 h-4" />
              Separate Files (ZIP)
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
