"use client";

import React, { useState } from "react";
import {
  Search,
  RotateCcw,
  Copy,
  Check,
  BookmarkPlus,
  RefreshCw,
  Download,
  Code2,
  AlertCircle,
  CheckCircle2,
  Radio,
  Info,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, PageHeader } from "@/components/ui/primitives";
import { normalizeIndianMobile } from "@/lib/phone";
import {
  formatDateTime,
  formatDuration,
  formatIndianDisplay,
  getOperatorBadgeClass,
  getStatusBadgeClass,
} from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";
import { PERMISSIONS } from "@/lib/rbac";

interface LookupResult {
  requestId: string;
  requestRef: string;
  originalNumber: string;
  normalizedNumber: string | null;
  country: string;
  formatValid: boolean;
  validationError: string | null;
  status: string;
  rawOperator: string | null;
  normalizedOperator: string;
  telecomCircle: string;
  numberType?: string;
  mnpStatus: string;
  providerOrderId?: string | null;
  providerName: string;
  apiVersion: string;
  lookupMode: "DEMO" | "LIVE";
  isCached: boolean;
  processingMs: number;
  verifiedAt: string;
  errorCode: string | null;
  errorMessage: string | null;
  rawResponse?: Record<string, unknown> | null;
  previousVerification?: {
    verifiedAt: string;
    normalizedOperator: string;
    telecomCircle: string;
    status: string;
  } | null;
}

export default function SingleLookupPage() {
  const { hasPerm } = useAuth();
  const { toast } = useToast();

  const [mobileInput, setMobileInput] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerRef, setCustomerRef] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const previewNorm = mobileInput.trim() ? normalizeIndianMobile(mobileInput) : null;

  const runLookup = async (forceRefresh = false, saveToContacts = false) => {
    if (!mobileInput.trim()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/lookup/single", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mobileNumber: mobileInput,
          customerName: customerName || undefined,
          customerRef: customerRef || undefined,
          forceRefresh,
          saveToContacts,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: "Lookup failed", message: data.error || "Unknown error" });
        return;
      }
      setResult(data);
      if (saveToContacts) {
        toast({ type: "success", title: "Saved to Contacts", message: "Contact record updated." });
      }
    } catch {
      toast({ type: "error", title: "Network error", message: "Could not reach verification API." });
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    const text = [
      `Number: ${result.normalizedNumber ? formatIndianDisplay(result.normalizedNumber) : result.originalNumber}`,
      `Operator: ${result.normalizedOperator}`,
      `Circle: ${result.telecomCircle}`,
      `Status: ${result.status} (${result.lookupMode})`,
      `Ref: ${result.requestRef}`,
      `Verified: ${formatDateTime(result.verifiedAt)}`,
    ].join("\n");
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast({ type: "success", title: "Copied to clipboard" });
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJson = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${result.requestRef}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleReset = () => {
    setMobileInput("");
    setCustomerName("");
    setCustomerRef("");
    setResult(null);
    setShowRaw(false);
  };

  return (
    <AppShell>
      <PageHeader
        title="Single Mobile Number Lookup"
        description="Validate Indian mobile formats and inspect current operator & telecom circle."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Input Form */}
        <Card className="p-5 sm:p-6 lg:col-span-5 h-fit">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runLookup(false, false);
            }}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                Country
              </label>
              <div className="h-10 px-3 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] flex items-center gap-2 text-sm text-[var(--text-primary)]">
                <span>🇮🇳</span>
                <span className="font-medium">India (+91)</span>
                <span className="ml-auto text-[10px] text-[var(--text-secondary)]">Supported</span>
              </div>
            </div>

            <div>
              <label htmlFor="mobile-input" className="block text-xs font-medium text-[var(--text-primary)] mb-1.5">
                Mobile Number
              </label>
              <Input
                id="mobile-input"
                type="text"
                inputMode="tel"
                value={mobileInput}
                onChange={(e) => setMobileInput(e.target.value)}
                placeholder="+91 98765 43210 or 9876543210"
                className="font-mono text-base h-11"
                autoFocus
              />
              {previewNorm && (
                <p
                  className={`text-xs mt-1.5 flex items-center gap-1.5 ${
                    previewNorm.isValid ? "text-emerald-600" : "text-amber-600"
                  }`}
                >
                  {previewNorm.isValid ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Normalized: <span className="font-mono font-medium">{previewNorm.normalized}</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3.5 h-3.5" />
                      {previewNorm.error}
                    </>
                  )}
                </p>
              )}
              <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                Accepts +91, 91, 0 prefixes, spaces, and hyphens automatically.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Customer Name (optional)
                </label>
                <Input
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Optional label"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Reference ID (optional)
                </label>
                <Input
                  value={customerRef}
                  onChange={(e) => setCustomerRef(e.target.value)}
                  placeholder="e.g. LEAD-102"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="submit" loading={loading} className="flex-1 min-w-[140px]">
                <Search className="w-4 h-4" />
                Verify Number
              </Button>
              <Button type="button" variant="outline" onClick={handleReset}>
                <RotateCcw className="w-4 h-4" />
                Reset
              </Button>
            </div>
          </form>

          <div className="mt-6 pt-4 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] space-y-1.5">
            <p className="flex items-start gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-blue-500" />
              Operator lookup identifies the telecom operator and registered circle. It does <strong>not</strong> confirm active SIM reachability, prepaid/postpaid status, subscriber name, or live physical location.
            </p>
          </div>
        </Card>

        {/* Results Card */}
        <div className="lg:col-span-7">
          {!result ? (
            <Card className="p-10 text-center flex flex-col items-center justify-center min-h-[340px]">
              <div className="w-14 h-14 rounded-2xl bg-[var(--bg-surface-muted)] flex items-center justify-center text-[#2563EB] mb-4">
                <Radio className="w-7 h-7" />
              </div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                Ready to verify
              </h2>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm mt-1">
                Enter any 10-digit Indian mobile number on the left and press Enter to inspect its current telecom operator, circle, and format validation status.
              </p>
            </Card>
          ) : (
            <Card className="overflow-hidden">
              {/* Top status strip */}
              <div className="px-6 py-4 bg-[var(--bg-surface-muted)]/60 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-[var(--text-secondary)]">Mobile Number</p>
                  <p className="text-xl font-bold font-mono tracking-tight text-[var(--text-primary)]">
                    {result.normalizedNumber
                      ? formatIndianDisplay(result.normalizedNumber)
                      : result.originalNumber}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className={getStatusBadgeClass(result.status)}>
                    {result.status}
                  </Badge>
                  <Badge className={result.lookupMode === "DEMO" ? getStatusBadgeClass("DEMO") : getStatusBadgeClass("SUCCESS")}>
                    {result.lookupMode === "DEMO" ? "Demo Mode" : "Live API"}
                  </Badge>
                  {result.isCached && (
                    <Badge className={getStatusBadgeClass("CACHED")}>Cached Result</Badge>
                  )}
                </div>
              </div>

              <div className="p-6 space-y-5">
                {result.errorMessage && (
                  <div className="rounded-lg border border-red-200 bg-red-50 dark:bg-red-950/40 dark:border-red-900 p-3 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold">{result.errorCode || "Lookup Error"}</p>
                      <p className="mt-0.5">{result.errorMessage}</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-[var(--border-subtle)] p-4">
                    <p className="text-xs text-[var(--text-secondary)]">Current Telecom Operator</p>
                    <div className="mt-2 flex items-center gap-2">
                      <Badge className={`${getOperatorBadgeClass(result.normalizedOperator)} text-sm px-3 py-1`}>
                        {result.normalizedOperator}
                      </Badge>
                      {result.rawOperator && result.rawOperator !== result.normalizedOperator && (
                        <span className="text-[11px] text-[var(--text-secondary)]">
                          (Raw: {result.rawOperator})
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] p-4">
                    <p className="text-xs text-[var(--text-secondary)]">Telecom Circle</p>
                    <p className="mt-2 text-base font-semibold text-[var(--text-primary)]">
                      {result.telecomCircle || "Not Available"}
                    </p>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3 text-xs pt-2 border-t border-[var(--border-subtle)]">
                  <div>
                    <p className="text-[var(--text-secondary)]">Country</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">{result.country}</p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Format Validation</p>
                    <p className={`font-medium mt-0.5 ${result.formatValid ? "text-emerald-600" : "text-red-600"}`}>
                      {result.formatValid ? "Valid Format" : "Invalid Format"}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Ported / MNP Status</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">{result.mnpStatus || "Not Available"}</p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Connection Type</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">{result.numberType || "Not Available"}</p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">API Provider</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">
                      {result.providerName} ({result.apiVersion})
                    </p>
                  </div>
                  {result.providerOrderId && (
                    <div>
                      <p className="text-[var(--text-secondary)]">Provider Order ID</p>
                      <p className="font-mono font-medium text-[var(--text-primary)] mt-0.5">{result.providerOrderId}</p>
                    </div>
                  )}
                  <div>
                    <p className="text-[var(--text-secondary)]">Processing Time</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">
                      {formatDuration(result.processingMs)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[var(--text-secondary)]">Reference ID</p>
                    <p className="font-mono font-medium text-[var(--text-primary)] mt-0.5">{result.requestRef}</p>
                  </div>
                  <div className="col-span-2 sm:col-span-3">
                    <p className="text-[var(--text-secondary)]">Verified Timestamp</p>
                    <p className="font-medium text-[var(--text-primary)] mt-0.5">
                      {formatDateTime(result.verifiedAt)}
                    </p>
                  </div>
                </div>

                {result.previousVerification && (
                  <div className="rounded-lg bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 p-3 text-xs text-blue-800 dark:text-blue-200">
                    <strong>Previous Verification:</strong> {result.previousVerification.normalizedOperator} ·{" "}
                    {result.previousVerification.telecomCircle} on{" "}
                    {formatDateTime(result.previousVerification.verifiedAt)}
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--border-subtle)]">
                  <Button variant="outline" size="sm" onClick={() => void handleCopy()}>
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Result
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleDownloadJson}>
                    <Download className="w-3.5 h-3.5" />
                    Download JSON
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void runLookup(true, false)}
                    loading={loading}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Force Reverify
                  </Button>
                  {hasPerm(PERMISSIONS.CONTACTS_EDIT) && result.formatValid && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void runLookup(false, true)}
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                      Save to Contacts
                    </Button>
                  )}
                  {hasPerm(PERMISSIONS.LOOKUP_RAW_VIEW) && result.rawResponse && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowRaw((v) => !v)}
                    >
                      <Code2 className="w-3.5 h-3.5" />
                      {showRaw ? "Hide" : "View"} Raw Response
                    </Button>
                  )}
                </div>

                {showRaw && result.rawResponse && (
                  <pre className="rounded-lg bg-slate-950 text-slate-100 p-4 text-xs overflow-x-auto font-mono">
                    {JSON.stringify(result.rawResponse, null, 2)}
                  </pre>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
