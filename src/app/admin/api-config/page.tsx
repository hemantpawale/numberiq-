"use client";

import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Activity, Save, FlaskConical, Lock } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, PageHeader, Select } from "@/components/ui/primitives";
import { formatDateTime, getStatusBadgeClass } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";

export default function ApiConfigPage() {
  const { toast } = useToast();
  const { refreshAuth } = useAuth();

  const { data, refetch } = useQuery({
    queryKey: ["api-config"],
    queryFn: async () => {
      const res = await fetch("/api/admin/api-config", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      return res.json();
    },
  });

  const datayuge = (data?.configs || []).find((c: Record<string, unknown>) => c.providerName === "datayuge");
  const hlr = (data?.configs || []).find((c: Record<string, unknown>) => c.providerName === "datayuge-hlr");

  const [form, setForm] = useState({
    apiVersion: "V4",
    baseUrl: "https://api.datayuge.com",
    apiPath: "",
    apiKey: "",
    httpMethod: "GET",
    timeoutMs: 30000,
    maxConcurrency: 5,
    rateLimitPerMinute: 120,
    maxDailyRequests: 10000,
    maxMonthlyRequests: 250000,
    retryLimit: 3,
    cacheDurationHours: 168,
    estimatedCostPerReq: 0,
    isEnabled: false,
    demoMode: true,
  });

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testNumber, setTestNumber] = useState("9876543210");
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; durationMs?: number } | null>(null);

  useEffect(() => {
    if (!datayuge) return;
    setForm({
      apiVersion: String(datayuge.apiVersion || "V4"),
      baseUrl: String(datayuge.baseUrl || "https://api.datayuge.com"),
      apiPath: String(datayuge.apiPath || ""),
      apiKey: "",
      httpMethod: String(datayuge.httpMethod || "GET"),
      timeoutMs: Number(datayuge.timeoutMs || 30000),
      maxConcurrency: Number(datayuge.maxConcurrency || 5),
      rateLimitPerMinute: Number(datayuge.rateLimitPerMinute || 120),
      maxDailyRequests: Number(datayuge.maxDailyRequests || 10000),
      maxMonthlyRequests: Number(datayuge.maxMonthlyRequests || 250000),
      retryLimit: Number(datayuge.retryLimit ?? 3),
      cacheDurationHours: Number(datayuge.cacheDurationHours ?? 168),
      estimatedCostPerReq: Number(datayuge.estimatedCostPerReq ?? 0),
      isEnabled: Boolean(datayuge.isEnabled),
      demoMode: Boolean(datayuge.demoMode),
    });
  }, [datayuge]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/api-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          apiKey: form.apiKey.trim() || undefined,
          apiPath: form.apiPath.trim() || null,
        }),
      });
      const d = await res.json();
      if (!res.ok) {
        toast({ type: "error", title: "Save failed", message: d.error });
        return;
      }
      setForm((prev) => ({ ...prev, apiKey: "" }));
      toast({ type: "success", title: "Configuration saved", message: d.healthMessage });
      void refetch();
      void refreshAuth();
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch("/api/admin/api-config/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ testNumber }),
      });
      const d = await res.json();
      setTestResult({
        ok: Boolean(d.ok),
        message: d.message || d.error || "Test completed",
        durationMs: d.durationMs,
      });
      void refetch();
    } finally {
      setTesting(false);
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="API Configuration"
        description="Configure your official Datayuge Operator Detection API credentials securely on the backend."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#2563EB]" />
              <div>
                <h2 className="text-base font-semibold">Datayuge Operator Lookup API</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Encrypted at rest (AES-256-GCM). Credentials are never returned to the browser.
                </p>
              </div>
            </div>
            <Badge className={getStatusBadgeClass(String(datayuge?.lastHealthStatus || "DEMO"))}>
              {String(datayuge?.lastHealthStatus || "DEMO_MODE")}
            </Badge>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            {/* Mode Switch */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-[var(--bg-surface-muted)] p-4">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.demoMode}
                  onChange={(e) => setForm({ ...form, demoMode: e.target.checked })}
                  className="mt-1 accent-[#2563EB]"
                />
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Demo Mode</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Uses deterministic simulated responses. Uncheck for real Live Datayuge requests.
                  </p>
                </div>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isEnabled}
                  onChange={(e) => setForm({ ...form, isEnabled: e.target.checked })}
                  className="mt-1 accent-[#2563EB]"
                />
                <div>
                  <p className="text-xs font-semibold text-[var(--text-primary)]">Enable Live Provider</p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Allows backend worker to execute authorized calls to Datayuge.
                  </p>
                </div>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium mb-1">API Version</label>
                <Select value={form.apiVersion} onChange={(e) => setForm({ ...form, apiVersion: e.target.value })}>
                  <option value="V4">V4 (Recommended — flat operator/circle)</option>
                  <option value="V1">V1 (Wrapped success/data envelope)</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">HTTP Method</label>
                <Select value={form.httpMethod} onChange={(e) => setForm({ ...form, httpMethod: e.target.value })}>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </Select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Base URL (SSRF-restricted to *.datayuge.com)</label>
              <Input
                required
                value={form.baseUrl}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                placeholder="https://api.datayuge.com"
                className="font-mono text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">Account-Specific Endpoint Path</label>
              <Input
                value={form.apiPath}
                onChange={(e) => setForm({ ...form, apiPath: e.target.value })}
                placeholder="/v4/your-account-specific-path"
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-[var(--text-secondary)] mt-1">
                Datayuge assigns a unique endpoint path after subscription. Do not guess or invent a path.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Datayuge API Key{" "}
                <span className="text-[var(--text-secondary)] font-normal">
                  (Current: {String(datayuge?.apiKeyMasked || "Not Configured")})
                </span>
              </label>
              <Input
                type="password"
                value={form.apiKey}
                onChange={(e) => setForm({ ...form, apiKey: e.target.value })}
                placeholder="Leave blank to keep existing key, or paste new key to rotate"
                className="font-mono text-xs"
                autoComplete="new-password"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div>
                <label className="block text-xs font-medium mb-1">Timeout (ms)</label>
                <Input type="number" value={form.timeoutMs} onChange={(e) => setForm({ ...form, timeoutMs: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Max Parallel</label>
                <Input type="number" value={form.maxConcurrency} onChange={(e) => setForm({ ...form, maxConcurrency: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Daily Limit</label>
                <Input type="number" value={form.maxDailyRequests} onChange={(e) => setForm({ ...form, maxDailyRequests: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Monthly Limit</label>
                <Input type="number" value={form.maxMonthlyRequests} onChange={(e) => setForm({ ...form, maxMonthlyRequests: Number(e.target.value) })} />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Retry Limit</label>
                <Input type="number" value={form.retryLimit} onChange={(e) => setForm({ ...form, retryLimit: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Cache Hours</label>
                <Input type="number" value={form.cacheDurationHours} onChange={(e) => setForm({ ...form, cacheDurationHours: Number(e.target.value) })} />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Est. Cost/Req (INR)</label>
                <Input type="number" step="0.01" min="0" value={form.estimatedCostPerReq} onChange={(e) => setForm({ ...form, estimatedCostPerReq: Number(e.target.value) })} />
              </div>
            </div>

            <div className="pt-3 flex justify-end">
              <Button type="submit" loading={saving}>
                <Save className="w-4 h-4" /> Save Configuration
              </Button>
            </div>
          </form>
        </Card>

        {/* Connection Test & HLR Status */}
        <div className="lg:col-span-4 space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-sm font-semibold">Test API Connection</h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Send a test lookup using a 10-digit Indian mobile number authorized for testing.
            </p>
            <Input
              value={testNumber}
              onChange={(e) => setTestNumber(e.target.value)}
              placeholder="9876543210"
              className="font-mono"
            />
            <Button variant="secondary" loading={testing} onClick={() => void handleTest()} className="w-full">
              <Activity className="w-4 h-4" /> Run Connection Test
            </Button>
            {testResult && (
              <div
                className={`rounded-lg border p-3 text-xs ${
                  testResult.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200"
                    : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900 dark:text-red-200"
                }`}
              >
                <p className="font-semibold">{testResult.ok ? "Test Passed" : "Test Failed"}</p>
                <p className="mt-1">{testResult.message}</p>
              </div>
            )}
            <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
              Last check: {formatDateTime(datayuge?.lastHealthCheckAt as string | null)}
            </div>
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold">HLR Lookup API</h3>
              </div>
              <Badge className="bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700">
                Not Configured
              </Badge>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              Future-ready module for number assignment & network reachability. Per policy, HLR Lookup remains disabled until official credentials, coverage, and response docs are supplied.
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Status: {String(hlr?.lastHealthMessage || "Awaiting credentials.")}
            </p>
          </Card>

          <Card className="p-5 text-xs text-[var(--text-secondary)] space-y-2">
            <div className="flex items-center gap-2 text-[var(--text-primary)] font-semibold">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> Security Controls
            </div>
            <ul className="list-disc pl-4 space-y-1">
              <li>All Datayuge calls run strictly server-side</li>
              <li>Hosts validated against approved Datayuge domain list</li>
              <li>API keys never logged or included in exported reports</li>
              <li>Circuit breaker protects against provider outages</li>
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
