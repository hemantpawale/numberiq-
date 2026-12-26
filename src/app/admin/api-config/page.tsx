"use client";

import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Activity, Save, FlaskConical, Lock, AlertTriangle, Pencil, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { Badge, Button, Card, Input, PageHeader, Select } from "@/components/ui/primitives";
import { formatDateTime, getStatusBadgeClass } from "@/lib/utils";
import { useAuth, useToast } from "@/components/providers";

type ProviderId = "datayuge" | "way2api" | "numverify" | "libphonenumber";

interface ProviderConfigDTO {
  id: string;
  providerName: string;
  apiType: string;
  apiVersion: string;
  baseUrl: string;
  apiPath: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  httpMethod: string;
  timeoutMs: number;
  maxConcurrency: number;
  rateLimitPerMinute: number;
  maxDailyRequests: number;
  maxMonthlyRequests: number;
  retryLimit: number;
  cacheDurationHours: number;
  estimatedCostPerReq: number;
  isEnabled: boolean;
  demoMode: boolean;
  isActive: boolean;
  lastHealthStatus: string;
  lastHealthMessage: string | null;
  lastHealthCheckAt: string | null;
}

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

  const configs = (data?.configs || []) as ProviderConfigDTO[];
  const activeProviderFromDb = (data?.activeProvider || "datayuge") as ProviderId;
  const activeJobsCount = Number(data?.activeJobsCount || 0);
  const hlr = configs.find((c) => c.providerName === "datayuge-hlr");

  const [selectedProvider, setSelectedProvider] = useState<ProviderId>("datayuge");
  const [initialized, setInitialized] = useState(false);

  const selectedConfig = configs.find((c) => c.providerName === selectedProvider);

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
  const [isEditing, setIsEditing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testNumber, setTestNumber] = useState("9876543210");
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    durationMs?: number;
    numberType?: string;
    orderId?: string | null;
    charged?: boolean | null;
  } | null>(null);

  // Set dropdown initially to the persisted active provider
  useEffect(() => {
    if (!initialized && data?.activeProvider) {
      setSelectedProvider(activeProviderFromDb);
      setInitialized(true);
    }
  }, [data?.activeProvider, activeProviderFromDb, initialized]);

  // Populate form fields dynamically whenever selected provider or fetched data changes
  useEffect(() => {
    if (selectedProvider === "way2api") {
      setForm({
        apiVersion: "V1",
        baseUrl: selectedConfig?.baseUrl?.includes("way2api.com")
          ? selectedConfig.baseUrl
          : "https://app.way2api.com",
        apiPath: selectedConfig?.apiPath || "/api/v1/operator-circle/check",
        apiKey: "",
        httpMethod: "POST",
        timeoutMs: Number(selectedConfig?.timeoutMs || 30000),
        maxConcurrency: Number(selectedConfig?.maxConcurrency || 3),
        rateLimitPerMinute: Number(selectedConfig?.rateLimitPerMinute || 5000),
        maxDailyRequests: Number(selectedConfig?.maxDailyRequests || 10000),
        maxMonthlyRequests: Number(selectedConfig?.maxMonthlyRequests || 300000),
        retryLimit: Number(selectedConfig?.retryLimit ?? 1000),
        cacheDurationHours: Number(selectedConfig?.cacheDurationHours ?? 168),
        estimatedCostPerReq: Number(selectedConfig?.estimatedCostPerReq ?? 0),
        isEnabled: Boolean(selectedConfig?.isEnabled),
        demoMode: selectedConfig ? Boolean(selectedConfig.demoMode) : true,
      });
    } else if (selectedProvider === "numverify") {
      setForm({
        apiVersion: "V1",
        baseUrl:
          selectedConfig?.baseUrl?.includes("apilayer")
            ? selectedConfig.baseUrl
            : "https://apilayer.net/api",
        apiPath: selectedConfig?.apiPath || "/validate",
        apiKey: "",
        httpMethod: "GET",
        timeoutMs: Number(selectedConfig?.timeoutMs || 30000),
        maxConcurrency: Number(selectedConfig?.maxConcurrency || 3),
        rateLimitPerMinute: Number(selectedConfig?.rateLimitPerMinute || 60),
        maxDailyRequests: Number(selectedConfig?.maxDailyRequests || 1000),
        maxMonthlyRequests: Number(selectedConfig?.maxMonthlyRequests || 10000),
        retryLimit: Number(selectedConfig?.retryLimit ?? 2),
        cacheDurationHours: Number(selectedConfig?.cacheDurationHours ?? 168),
        estimatedCostPerReq: Number(selectedConfig?.estimatedCostPerReq ?? 0),
        isEnabled: Boolean(selectedConfig?.isEnabled),
        demoMode: selectedConfig ? Boolean(selectedConfig.demoMode) : true,
      });
    } else if (selectedProvider === "libphonenumber") {
      setForm({
        apiVersion: "V1",
        baseUrl: "https://offline.local",
        apiPath: "/validate",
        apiKey: "",
        httpMethod: "GET",
        timeoutMs: 5000,
        maxConcurrency: 10,
        rateLimitPerMinute: 5000,
        maxDailyRequests: 100000,
        maxMonthlyRequests: 3000000,
        retryLimit: 0,
        cacheDurationHours: 168,
        estimatedCostPerReq: 0,
        isEnabled: true,
        demoMode: false,
      });
    } else {
      setForm({
        apiVersion: selectedConfig?.apiVersion || "V4",
        baseUrl: selectedConfig?.baseUrl?.includes("datayuge.com")
          ? selectedConfig.baseUrl
          : "https://api.datayuge.com",
        apiPath: selectedConfig?.apiPath || "",
        apiKey: "",
        httpMethod: selectedConfig?.httpMethod || "GET",
        timeoutMs: Number(selectedConfig?.timeoutMs || 30000),
        maxConcurrency: Number(selectedConfig?.maxConcurrency || 5),
        rateLimitPerMinute: Number(selectedConfig?.rateLimitPerMinute || 120),
        maxDailyRequests: Number(selectedConfig?.maxDailyRequests || 10000),
        maxMonthlyRequests: Number(selectedConfig?.maxMonthlyRequests || 250000),
        retryLimit: Number(selectedConfig?.retryLimit ?? 3),
        cacheDurationHours: Number(selectedConfig?.cacheDurationHours ?? 168),
        estimatedCostPerReq: Number(selectedConfig?.estimatedCostPerReq ?? 0),
        isEnabled: Boolean(selectedConfig?.isEnabled),
        demoMode: selectedConfig ? Boolean(selectedConfig.demoMode) : true,
      });
    }
    setTestResult(null);
  }, [selectedConfig, selectedProvider]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/admin/api-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          providerName: selectedProvider,
          httpMethod:
            selectedProvider === "way2api"
              ? "POST"
              : selectedProvider === "numverify" || selectedProvider === "libphonenumber"
                ? "GET"
                : form.httpMethod,
          apiVersion:
            selectedProvider === "way2api" || selectedProvider === "numverify" || selectedProvider === "libphonenumber"
              ? "V1"
              : form.apiVersion,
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
      setIsEditing(false);
      toast({
        type: "success",
        title: `${selectedProvider === "way2api" ? "Way2API" : selectedProvider === "numverify" ? "Numverify" : selectedProvider === "libphonenumber" ? "Google libphonenumber" : "Datayuge"} saved as active provider`,
        message: d.healthMessage,
      });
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
        body: JSON.stringify({
          testNumber,
          providerName: selectedProvider,
        }),
      });
      const d = await res.json();
      setTestResult({
        ok: Boolean(d.ok),
        message: d.message || d.error || "Test completed",
        durationMs: d.durationMs,
        numberType: d.numberType,
        orderId: d.orderId,
        charged: d.charged,
      });
      void refetch();
    } finally {
      setTesting(false);
    }
  };

  const isWay2Api = selectedProvider === "way2api";
  const isSwitching = selectedProvider !== activeProviderFromDb;

  return (
    <AppShell>
      <PageHeader
        title="API Configuration"
        description="Configure Datayuge or Way2API independently. Only one selected provider is active at a time across NumberIQ."
      />

      {activeJobsCount > 0 && isSwitching && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>
            <strong>{activeJobsCount} verification job(s)</strong> are currently running or queued. Complete or cancel active jobs before switching the active provider.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="p-6 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-5 border-b border-[var(--border-subtle)]">
            <div className="flex items-center gap-2.5">
              <KeyRound className="w-5 h-5 text-[#2563EB]" />
              <div>
                <h2 className="text-base font-semibold">
                  {isWay2Api ? "Way2API Operator & Circle API" : "Datayuge Operator Lookup API"}
                </h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  Encrypted at rest (AES-256-GCM). Credentials are never returned to the browser.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedProvider === activeProviderFromDb && (
                <Badge className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800">
                  Active Provider
                </Badge>
              )}
              <Badge className={getStatusBadgeClass(String(selectedConfig?.lastHealthStatus || "DEMO_MODE"))}>
                {String(selectedConfig?.lastHealthStatus || "DEMO_MODE")}
              </Badge>
              {!isEditing ? (
                <Button size="sm" variant="secondary" onClick={() => setIsEditing(true)}>
                  <Pencil className="w-3.5 h-3.5" /> Edit Configuration
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setIsEditing(false);
                    setSelectedProvider(activeProviderFromDb);
                    setForm((prev) => ({ ...prev, apiKey: "" }));
                  }}
                >
                  <X className="w-3.5 h-3.5" /> Cancel
                </Button>
              )}
            </div>
          </div>

          {!isEditing ? (
            <div className="space-y-5">
              <div className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-surface-muted)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p>
                  Configuration is <strong className="text-[var(--text-primary)]">locked in read-only mode</strong> to prevent accidental changes. Click <strong className="text-[var(--text-primary)]">Edit Configuration</strong> above to modify credentials, limits, or switch providers.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">Active Provider</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                    {activeProviderFromDb === "way2api"
                      ? "Way2API (Operator & Circle)"
                      : activeProviderFromDb === "numverify"
                        ? "Numverify (Phone Validation)"
                        : activeProviderFromDb === "libphonenumber"
                          ? "Google libphonenumber (Offline)"
                          : `Datayuge (${selectedConfig?.apiVersion || "V4"})`}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">Mode & Status</p>
                  <p className="text-sm font-semibold text-[var(--text-primary)] mt-1">
                    {selectedConfig?.demoMode ? "Demo Mode (Simulated)" : selectedConfig?.isEnabled ? "Live Provider Enabled" : "Disabled / Not Configured"}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">Base URL</p>
                  <p className="font-mono font-medium text-[var(--text-primary)] mt-1 break-all">
                    {selectedConfig?.baseUrl || (isWay2Api ? "https://app.way2api.com" : "https://api.datayuge.com")}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">Endpoint Path</p>
                  <p className="font-mono font-medium text-[var(--text-primary)] mt-1 break-all">
                    {selectedConfig?.apiPath || "Not Configured"}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">API Key (Encrypted)</p>
                  <p className="font-mono font-medium text-[var(--text-primary)] mt-1">
                    {selectedConfig?.apiKeyMasked || "Not Configured"}
                  </p>
                </div>
                <div className="rounded-xl border border-[var(--border-subtle)] p-3.5">
                  <p className="text-[var(--text-secondary)]">HTTP Method / Auth</p>
                  <p className="font-medium text-[var(--text-primary)] mt-1">
                    {isWay2Api ? "POST · Bearer Token" : `${selectedConfig?.httpMethod || "GET"} · Query API Key`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--border-subtle)] text-xs">
                <div>
                  <p className="text-[var(--text-secondary)]">Timeout</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.timeoutMs ?? 30000} ms</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Max Parallel</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.maxConcurrency ?? (isWay2Api ? 3 : 5)}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Daily Limit</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.maxDailyRequests ?? 10000}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Monthly Limit</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.maxMonthlyRequests ?? (isWay2Api ? 300000 : 250000)}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Requests / Min</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.rateLimitPerMinute ?? (isWay2Api ? 5000 : 120)}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Retry Limit</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.retryLimit ?? (isWay2Api ? 1000 : 3)}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Cache Hours</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">{selectedConfig?.cacheDurationHours ?? 168}</p>
                </div>
                <div>
                  <p className="text-[var(--text-secondary)]">Est. Cost / Req</p>
                  <p className="font-semibold text-[var(--text-primary)] mt-0.5">₹{selectedConfig?.estimatedCostPerReq ?? 0}</p>
                </div>
              </div>
            </div>
          ) : (
          <form onSubmit={handleSave} className="space-y-4">
            {/* Single Active Provider Dropdown */}
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900 bg-blue-50/40 dark:bg-blue-950/20 p-4">
              <label htmlFor="api-provider-select" className="block text-xs font-semibold text-[var(--text-primary)] mb-1.5">
                API Provider (Single Active Provider)
              </label>
              <Select
                id="api-provider-select"
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value as ProviderId)}
              >
                <option value="datayuge">Datayuge (Operator Detection V4 / V1)</option>
                <option value="way2api">Way2API (Operator & Circle — POST / Bearer)</option>
                <option value="numverify">Numverify (Phone Validation — GET / access_key or APILayer)</option>
                <option value="libphonenumber">Google libphonenumber (Offline Format Validation)</option>
              </Select>
              <p className="text-[11px] text-[var(--text-secondary)] mt-1.5">
                Both configurations are saved independently. Clicking <strong>Save Configuration</strong> activates only the selected provider without failover or duplicate API calls.
              </p>
            </div>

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
                    Uses simulated responses for {isWay2Api ? "Way2API" : "Datayuge"}. Uncheck for live API calls.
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
                    Activates live server-side calls for {isWay2Api ? "Way2API" : "Datayuge"}.
                  </p>
                </div>
              </label>
            </div>

            {!isWay2Api ? (
              <>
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
              </>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">HTTP Method</label>
                    <Input disabled value="POST" className="font-mono text-xs" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium mb-1">Authentication</label>
                    <Input disabled value="Bearer Token (Authorization: Bearer <API_KEY>)" className="text-xs" />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Base URL (SSRF-restricted to *.way2api.com)</label>
                    <Input
                      required
                      value={form.baseUrl}
                      onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                      placeholder="https://app.way2api.com"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Endpoint Path</label>
                    <Input
                      required
                      value={form.apiPath}
                      onChange={(e) => setForm({ ...form, apiPath: e.target.value })}
                      placeholder="/api/v1/operator-circle/check"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-medium mb-1">
                {isWay2Api ? "Way2API Bearer API Key" : "Datayuge API Key"}{" "}
                <span className="text-[var(--text-secondary)] font-normal">
                  (Current: {String(selectedConfig?.apiKeyMasked || "Not Configured")})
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

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Requests / Min</label>
                <Input type="number" value={form.rateLimitPerMinute} onChange={(e) => setForm({ ...form, rateLimitPerMinute: Number(e.target.value) })} />
              </div>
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

            <div className="pt-3 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setIsEditing(false);
                  setSelectedProvider(activeProviderFromDb);
                  setForm((prev) => ({ ...prev, apiKey: "" }));
                }}
              >
                Cancel
              </Button>
              <Button type="submit" loading={saving} disabled={activeJobsCount > 0 && isSwitching}>
                <Save className="w-4 h-4" /> Save Configuration
              </Button>
            </div>
          </form>
          )}
        </Card>

        {/* Connection Test & HLR Status */}
        <div className="lg:col-span-4 space-y-6">
          <Card className="p-5 space-y-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="w-4 h-4 text-[#2563EB]" />
              <h3 className="text-sm font-semibold">
                Test {isWay2Api ? "Way2API" : "Datayuge"} Connection
              </h3>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Tests only the currently selected provider using an authorized 10-digit Indian mobile number.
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
                className={`rounded-lg border p-3 text-xs space-y-1 ${
                  testResult.ok
                    ? "bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200"
                    : "bg-red-50 border-red-200 text-red-800 dark:bg-red-950/40 dark:border-red-900 dark:text-red-200"
                }`}
              >
                <p className="font-semibold">{testResult.ok ? "Test Passed" : "Test Failed"}</p>
                <p>{testResult.message}</p>
                {testResult.orderId && <p className="font-mono text-[11px]">Order ID: {testResult.orderId}</p>}
                {typeof testResult.charged === "boolean" && (
                  <p className="text-[11px]">Charged: {testResult.charged ? "Yes" : "No"}</p>
                )}
              </div>
            )}
            <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
              Last check: {formatDateTime(selectedConfig?.lastHealthCheckAt || null)}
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
              Independent future-ready module for number assignment & network reachability. Disabled until official credentials are supplied.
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
              <li>Strictly single active provider (no failover or dual calls)</li>
              <li>Hosts validated against approved provider allowlists</li>
              <li>API keys encrypted at rest and never logged or exported</li>
              <li>Switching locked while bulk verification jobs are running</li>
            </ul>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
