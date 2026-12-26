"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { cn, formatDateTime } from "@/lib/utils";
import { useToast } from "@/components/providers";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  CheckCircle2,
  Clock,
  Coins,
  Download,
  GitBranch,
  HelpCircle,
  Layers,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  ScrollText,
  Server,
  Settings,
  ShieldCheck,
  Trash2,
  Wallet,
  XCircle,
} from "lucide-react";

type TabId =
  | "overview"
  | "providers"
  | "services"
  | "routing"
  | "wallet"
  | "transactions"
  | "logs"
  | "errors"
  | "analytics"
  | "alerts"
  | "settings";

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "providers", label: "API Providers", icon: Server },
  { id: "services", label: "API Services", icon: Layers },
  { id: "routing", label: "Smart Routing", icon: GitBranch },
  { id: "wallet", label: "Wallet & Billing", icon: Wallet },
  { id: "transactions", label: "Transactions", icon: Coins },
  { id: "logs", label: "API Activity Logs", icon: ScrollText },
  { id: "errors", label: "Error Intelligence", icon: AlertTriangle },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "alerts", label: "Alerts & Notifications", icon: Bell },
  { id: "settings", label: "Settings", icon: Settings },
];

const HEALTH_BADGE_MAP: Record<string, string> = {
  CONNECTED: "bg-emerald-100 text-emerald-700",
  DISCONNECTED: "bg-slate-100 text-slate-600",
  INVALID_CREDENTIALS: "bg-red-100 text-red-700",
  LOW_BALANCE: "bg-amber-100 text-amber-800",
  INSUFFICIENT_BALANCE: "bg-red-100 text-red-700",
  RATE_LIMITED: "bg-amber-100 text-amber-800",
  DEGRADED: "bg-orange-100 text-orange-700",
  TEMPORARILY_UNAVAILABLE: "bg-red-100 text-red-700",
  STATUS_UNKNOWN: "bg-slate-100 text-slate-600",
};

interface ControlData {
  provider: {
    name: string;
    version: string;
    mode: string;
    isEnabled: boolean;
    hasApiKey: boolean;
    apiKeyMasked: string;
    circuitOpen: boolean;
    consecutiveFailures: number;
    inFlightRequests: number;
  };
  providerWallet: {
    providerName: string;
    balancePaise: number | null;
    balanceSource: string;
    trialStatus: string;
    lastSyncMessage: string | null;
  };
  customerWallets: Array<{
    id: string;
    agency_id: string;
    agency_name: string;
    balance_paise: number;
    credit_limit_paise: number;
    enforce_balance: number;
  }>;
  metrics: {
    totalRequests: number;
    successfulRequests: number;
    failedRequests: number;
    chargedRequests: number;
    unchargedRequests: number;
    pendingRequests: number;
    unknownChargeRequests: number;
    reconciledRequests: number;
    refundedRequests: number;
    confirmedProviderExpensePaise: number;
    estimatedProviderExpensePaise: number;
    customerRevenuePaise: number;
    avgResponseMs: number;
    successRatePct: number;
    cacheHits: number;
    cacheMisses: number;
    duplicatesPrevented: number;
  };
  errorBreakdown: Array<{
    error_code: string;
    count: number;
    last_seen_at: string;
    sample_message: string;
  }>;
  billingConfigs: Array<{
    id: string;
    provider_name: string;
    api_service: string;
    display_name: string;
    billing_mode: string;
    provider_unit_cost_paise: number | null;
    customer_unit_price_paise: number;
    is_paused: number;
    trial_credits_note: string | null;
  }>;
  activeIncidents: Array<{
    id: string;
    incident_key: string;
    category: string;
    severity: string;
    occurrence_count: number;
    is_resolved: number;
    last_notified_at: string;
    last_message: string;
  }>;
}

interface ProviderRow {
  providerName: string;
  displayName: string;
  apiVersion: string;
  baseUrl: string;
  apiPath: string;
  httpMethod: string;
  authType: string;
  apiKeyMasked: string;
  isEnabled: boolean;
  demoMode: boolean;
  isCustom: boolean;
  priority: number;
  docsUrl: string;
  supportedServices: string[];
  rateLimitPerMinute: number;
  healthStatus: string;
  avgResponseMs: number;
  successRatePct: number;
  balancePaise: number | null;
  balanceSource: string;
}

interface RoutingRule {
  apiService: string;
  routingMode: string;
  primaryProvider: string;
  fallbackProviders: string[];
  autoFailoverEnabled: boolean;
  maxFailoverAttempts: number;
  allowFailoverOnlyUncharged: boolean;
}

interface FailoverEvent {
  id: string;
  request_ref: string | null;
  from_provider: string;
  to_provider: string;
  reason_code: string;
  from_billing_status: string;
  to_status: string;
  created_at: string;
}

interface LedgerRow {
  id: string;
  request_ref: string;
  provider_name: string;
  api_service: string;
  request_status: string;
  http_status: number | null;
  provider_message_code: string | null;
  internal_error_code: string | null;
  provider_order_id: string | null;
  provider_charged: number | null;
  billing_status: string;
  duration_ms: number;
  user_name?: string | null;
  created_at: string;
}

function fmtInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return "Not Available";
  return `₹${(paise / 100).toFixed(2)}`;
}

export default function ApiControlCenterPage() {
  const { toast } = useToast();
  const notify = {
    success: (title: string) => toast({ type: "success", title }),
    error: (title: string) => toast({ type: "error", title }),
  };
  const [tab, setTab] = useState<TabId>("overview");
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [data, setData] = useState<ControlData | null>(null);
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [routing, setRouting] = useState<RoutingRule | null>(null);
  const [failoverEvents, setFailoverEvents] = useState<FailoverEvent[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [activityLogs, setActivityLogs] = useState<LedgerRow[]>([]);

  const [billingFilter, setBillingFilter] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [manualBalance, setManualBalance] = useState("");
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [newProvider, setNewProvider] = useState({
    providerName: "",
    displayName: "",
    baseUrl: "https://",
    apiPath: "/api/v1/check",
    authType: "BEARER",
    apiKey: "",
    priority: 10,
    rateLimitPerMinute: 60,
    docsUrl: "",
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const ledParams = new URLSearchParams({ pageSize: "25" });
      if (billingFilter) ledParams.set("billingStatus", billingFilter);
      const logParams = new URLSearchParams({ pageSize: "25" });
      if (logSearch.trim()) logParams.set("search", logSearch.trim());

      const [ctrlRes, provRes, routeRes, ledRes, logRes] = await Promise.all([
        fetch(`/api/admin/api-control?days=${days}`, { cache: "no-store" }),
        fetch("/api/admin/providers", { cache: "no-store" }),
        fetch("/api/admin/routing", { cache: "no-store" }),
        fetch(`/api/admin/ledger?${ledParams.toString()}`, { cache: "no-store" }),
        fetch(`/api/admin/activity-logs?${logParams.toString()}`, { cache: "no-store" }),
      ]);

      if (ctrlRes.ok) setData(await ctrlRes.json());
      if (provRes.ok) {
        const j = await provRes.json();
        setProviders(j.providers || []);
      }
      if (routeRes.ok) {
        const j = await routeRes.json();
        setRouting(j.rule || null);
        setFailoverEvents(j.failoverEvents || []);
      }
      if (ledRes.ok) {
        const j = await ledRes.json();
        setLedger(j.items || []);
      }
      if (logRes.ok) {
        const j = await logRes.json();
        setActivityLogs(j.items || []);
      }
    } catch {
      notify.error("Network error loading Smart API Control Center");
    } finally {
      setLoading(false);
    }
  }, [days, billingFilter, logSearch]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function toggleServicePause(cfgId: string, paused: boolean) {
    setBusyId(cfgId);
    try {
      const res = await fetch("/api/admin/billing-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "update_endpoint", id: cfgId, isPaused: !paused }),
      });
      if (res.ok) {
        notify.success(!paused ? "API service paused" : "API service resumed");
        void loadAll();
      } else {
        notify.error("Failed to update service status");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function saveManualProviderBalance() {
    if (!data) return;
    const raw = manualBalance.trim();
    const paise = raw === "" ? null : Math.round(Number(raw) * 100);
    if (raw !== "" && (!Number.isFinite(paise) || (paise ?? 0) < 0)) {
      notify.error("Enter a valid INR balance");
      return;
    }
    setBusyId("wallet");
    try {
      const res = await fetch("/api/admin/billing-config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_provider_wallet",
          providerName: data.provider.name,
          balancePaise: paise,
        }),
      });
      if (res.ok) {
        notify.success("Manual provider balance saved");
        setManualBalance("");
        void loadAll();
      } else {
        notify.error("Failed to update provider wallet");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function saveRoutingRule() {
    if (!routing) return;
    setBusyId("routing");
    try {
      const res = await fetch("/api/admin/routing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(routing),
      });
      if (res.ok) {
        notify.success("Smart routing rules saved");
        void loadAll();
      } else {
        const j = await res.json().catch(() => ({}));
        notify.error(j.error || "Failed to save routing rules");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function addCustomProvider(e: React.FormEvent) {
    e.preventDefault();
    setBusyId("add_provider");
    try {
      const res = await fetch("/api/admin/providers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...newProvider,
          docsUrl: newProvider.docsUrl || "",
          supportedServices: ["operator-lookup"],
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        notify.success("Custom provider added");
        setShowAddProvider(false);
        setNewProvider({
          providerName: "",
          displayName: "",
          baseUrl: "https://",
          apiPath: "/api/v1/check",
          authType: "BEARER",
          apiKey: "",
          priority: 10,
          rateLimitPerMinute: 60,
          docsUrl: "",
        });
        void loadAll();
      } else {
        notify.error(j.error || "Could not add provider");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function removeProvider(providerName: string) {
    setBusyId(providerName);
    try {
      const res = await fetch(`/api/admin/providers?providerName=${encodeURIComponent(providerName)}`, {
        method: "DELETE",
      });
      const j = await res.json().catch(() => ({}));
      if (res.ok) {
        notify.success("Provider removed");
        void loadAll();
      } else {
        notify.error(j.error || "Could not delete provider");
      }
    } finally {
      setBusyId(null);
    }
  }

  async function reconcileRow(ledgerId: string, resolution: "CHARGED" | "UNCHARGED") {
    setBusyId(ledgerId);
    try {
      const res = await fetch("/api/admin/reconcile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ledgerId, resolution }),
      });
      if (res.ok) {
        notify.success(`Reconciled as ${resolution}`);
        void loadAll();
      } else {
        notify.error("Reconciliation failed");
      }
    } finally {
      setBusyId(null);
    }
  }

  const estProfitPaise = data
    ? data.metrics.customerRevenuePaise -
      (data.metrics.confirmedProviderExpensePaise + data.metrics.estimatedProviderExpensePaise)
    : 0;

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
              Smart API Control Center
            </h1>
            <p className="text-sm text-slate-500">
              Multi-provider registry, smart routing, separate wallets, error intelligence &amp; audit logs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            >
              <option value={1}>Last 24h</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            <button
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
              Refresh
            </button>
          </div>
        </div>

        {/* 11 Scrollable Tabs */}
        <div className="overflow-x-auto border-b border-slate-200 dark:border-slate-800">
          <div className="flex min-w-max gap-1 pb-2">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition sm:text-sm",
                  tab === t.id
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                )}
              >
                <t.icon className="h-3.5 w-3.5" />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* TAB 1: OVERVIEW */}
        {tab === "overview" && data && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: "Total Providers", value: providers.length, icon: Server, color: "text-blue-600" },
                { label: "Active Providers", value: providers.filter((p) => p.isEnabled).length, icon: CheckCircle2, color: "text-emerald-600" },
                { label: "Total Requests", value: data.metrics.totalRequests, icon: Activity, color: "text-slate-700" },
                { label: "Success Rate", value: `${data.metrics.successRatePct}%`, icon: ShieldCheck, color: "text-emerald-600" },
                { label: "Avg Response", value: `${data.metrics.avgResponseMs} ms`, icon: Clock, color: "text-indigo-600" },
                { label: "Failed Requests", value: data.metrics.failedRequests, icon: XCircle, color: "text-red-600" },
                { label: "Confirmed Expense", value: fmtInr(data.metrics.confirmedProviderExpensePaise), icon: Coins, color: "text-slate-700" },
                { label: "Customer Revenue", value: fmtInr(data.metrics.customerRevenuePaise), icon: Wallet, color: "text-emerald-600" },
                { label: "Est. Profit", value: fmtInr(estProfitPaise), icon: BarChart3, color: estProfitPaise >= 0 ? "text-emerald-600" : "text-red-600" },
                { label: "Active Alerts", value: data.activeIncidents.filter((i) => !i.is_resolved).length, icon: AlertTriangle, color: "text-amber-600" },
              ].map((c) => (
                <div
                  key={c.label}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>{c.label}</span>
                    <c.icon className={cn("h-4 w-4", c.color)} />
                  </div>
                  <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-white">
                    {c.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Active Provider Health
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {data.provider.name.toUpperCase()} ({data.provider.version}) · {data.provider.mode} · Key {data.provider.apiKeyMasked}
                </p>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">Circuit</div>
                    <div className="font-semibold">{data.provider.circuitOpen ? "OPEN" : "CLOSED"}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">In-Flight</div>
                    <div className="font-semibold">{data.provider.inFlightRequests}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">Unknown Chg</div>
                    <div className="font-semibold text-amber-600">{data.metrics.unknownChargeRequests}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Cost Optimization Summary
                </h2>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">Cache Hits</div>
                    <div className="font-semibold text-blue-600">{data.metrics.cacheHits}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">Deduped Calls</div>
                    <div className="font-semibold text-emerald-600">{data.metrics.duplicatesPrevented}</div>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-2.5 dark:bg-slate-800/60">
                    <div className="text-slate-500">Est. Expense</div>
                    <div className="font-semibold text-amber-600">{fmtInr(data.metrics.estimatedProviderExpensePaise)}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: API PROVIDERS */}
        {tab === "providers" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm text-slate-500">
                Built-in and custom REST providers managed independently with encrypted credentials.
              </p>
              <button
                onClick={() => setShowAddProvider((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" />
                Add Provider
              </button>
            </div>

            {showAddProvider && (
              <form
                onSubmit={(e) => void addCustomProvider(e)}
                className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <input
                  required
                  placeholder="slug (e.g. my-provider)"
                  value={newProvider.providerName}
                  onChange={(e) => setNewProvider({ ...newProvider, providerName: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="Display Name"
                  value={newProvider.displayName}
                  onChange={(e) => setNewProvider({ ...newProvider, displayName: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="https://api.example.com"
                  value={newProvider.baseUrl}
                  onChange={(e) => setNewProvider({ ...newProvider, baseUrl: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="/api/v1/check"
                  value={newProvider.apiPath}
                  onChange={(e) => setNewProvider({ ...newProvider, apiPath: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <select
                  value={newProvider.authType}
                  onChange={(e) => setNewProvider({ ...newProvider, authType: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="BEARER">Bearer Token</option>
                  <option value="API_KEY_HEADER">API Key Header</option>
                  <option value="API_KEY_QUERY">API Key Query Param</option>
                  <option value="BASIC">Basic Auth</option>
                </select>
                <input
                  type="password"
                  placeholder="API Key (optional)"
                  value={newProvider.apiKey}
                  onChange={(e) => setNewProvider({ ...newProvider, apiKey: e.target.value })}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddProvider(false)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyId === "add_provider"}
                    className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50"
                  >
                    Save Provider
                  </button>
                </div>
              </form>
            )}

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {providers.map((p) => (
                <div
                  key={p.providerName}
                  className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {p.displayName}
                        </span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", HEALTH_BADGE_MAP[p.healthStatus] || "bg-slate-100 text-slate-600")}>
                          {p.healthStatus.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {p.baseUrl}{p.apiPath} · {p.httpMethod} · {p.authType}
                      </p>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      P{p.priority}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-500">
                    <div>Key: <span className="font-mono text-slate-700 dark:text-slate-300">{p.apiKeyMasked}</span></div>
                    <div>Success: <span className="font-semibold">{p.successRatePct}%</span></div>
                    <div>Latency: <span className="font-semibold">{p.avgResponseMs} ms</span></div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    {p.docsUrl && (
                      <a
                        href={p.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium hover:bg-slate-50 dark:border-slate-700"
                      >
                        Docs
                      </a>
                    )}
                    <Link
                      href="/admin/api-config"
                      className="rounded-lg border border-blue-200 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
                    >
                      Configure
                    </Link>
                    {p.isCustom && (
                      <button
                        disabled={busyId === p.providerName}
                        onClick={() => void removeProvider(p.providerName)}
                        className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-2.5 py-1 text-[11px] font-medium text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3 w-3" /> Remove
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: API SERVICES */}
        {tab === "services" && data && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Endpoint Services &amp; Dynamic Billing
            </h2>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {data.billingConfigs.map((cfg) => (
                <div key={cfg.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-slate-900 dark:text-white">{cfg.display_name}</span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {cfg.billing_mode}
                      </span>
                      <span className={cn("rounded px-1.5 py-0.5 text-[10px] font-semibold", cfg.is_paused ? "bg-amber-100 text-amber-700" : "bg-emerald-100 text-emerald-700")}>
                        {cfg.is_paused ? "PAUSED" : "ACTIVE"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Provider Unit Cost: {cfg.provider_unit_cost_paise === null ? "Unknown" : fmtInr(cfg.provider_unit_cost_paise)} · Customer Price: {fmtInr(cfg.customer_unit_price_paise)}
                    </p>
                  </div>
                  <button
                    disabled={busyId === cfg.id}
                    onClick={() => void toggleServicePause(cfg.id, Boolean(cfg.is_paused))}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium",
                      cfg.is_paused ? "bg-emerald-600 text-white" : "border border-amber-300 bg-amber-50 text-amber-800"
                    )}
                  >
                    {cfg.is_paused ? <PlayCircle className="h-3.5 w-3.5" /> : <PauseCircle className="h-3.5 w-3.5" />}
                    {cfg.is_paused ? "Resume" : "Pause"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: SMART ROUTING */}
        {tab === "routing" && routing && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 space-y-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Routing Mode</label>
                  <select
                    value={routing.routingMode}
                    onChange={(e) => setRouting({ ...routing, routingMode: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PRIMARY">Primary Provider</option>
                    <option value="LOWEST_COST">Lowest Cost</option>
                    <option value="FASTEST_RESPONSE">Fastest Response</option>
                    <option value="HIGHEST_RELIABILITY">Highest Reliability</option>
                    <option value="MANUAL">Manual Selection</option>
                    <option value="AUTO_FAILOVER">Automatic Failover (Uncharged Only)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Primary Provider</label>
                  <select
                    value={routing.primaryProvider}
                    onChange={(e) => setRouting({ ...routing, primaryProvider: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {providers.map((p) => (
                      <option key={p.providerName} value={p.providerName}>{p.displayName}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-6 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={routing.autoFailoverEnabled}
                    onChange={(e) => setRouting({ ...routing, autoFailoverEnabled: e.target.checked })}
                  />
                  Enable Automatic Failover
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={routing.allowFailoverOnlyUncharged}
                    onChange={(e) => setRouting({ ...routing, allowFailoverOnlyUncharged: e.target.checked })}
                  />
                  Failover ONLY on confirmed uncharged failures (double-billing protection)
                </label>
              </div>
              <button
                disabled={busyId === "routing"}
                onClick={() => void saveRoutingRule()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Save Routing Policy
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Failover History</h3>
              {failoverEvents.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No failover events recorded.</p>
              ) : (
                <div className="mt-2 space-y-2 text-xs">
                  {failoverEvents.map((ev) => (
                    <div key={ev.id} className="flex items-center justify-between rounded-lg border border-slate-100 p-2.5 dark:border-slate-800">
                      <span>{ev.from_provider} → {ev.to_provider} ({ev.reason_code})</span>
                      <span className="text-slate-500">{formatDateTime(ev.created_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 5: WALLET & BILLING */}
        {tab === "wallet" && data && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Provider Wallet ({data.provider.name})</h2>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  {data.providerWallet.balanceSource}
                </span>
              </div>
              <p className="mt-2 text-2xl font-bold">
                {data.providerWallet.balancePaise === null ? "Balance Unavailable" : fmtInr(data.providerWallet.balancePaise)}
              </p>
              <p className="mt-1 text-xs text-slate-500">{data.providerWallet.lastSyncMessage}</p>
              <div className="mt-3 flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Manual INR balance note"
                  value={manualBalance}
                  onChange={(e) => setManualBalance(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  disabled={busyId === "wallet"}
                  onClick={() => void saveManualProviderBalance()}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white dark:bg-blue-600"
                >
                  Save
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="text-sm font-semibold">NumberIQ Customer Wallets (Agencies)</h2>
              <div className="mt-3 space-y-2 text-xs">
                {data.customerWallets.map((w) => (
                  <div key={w.id} className="flex items-center justify-between rounded-lg border border-slate-100 p-3 dark:border-slate-800">
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">{w.agency_name}</div>
                      <div className="text-slate-500">Enforce limit: {w.enforce_balance ? "ON" : "OFF"}</div>
                    </div>
                    <div className="font-bold">{fmtInr(w.balance_paise)}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 6: TRANSACTIONS */}
        {tab === "transactions" && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Append-Only Transaction Ledger</h2>
              <div className="flex items-center gap-2">
                <select
                  value={billingFilter}
                  onChange={(e) => setBillingFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">All Billing Statuses</option>
                  <option value="CHARGED">Charged</option>
                  <option value="UNCHARGED">Uncharged</option>
                  <option value="CHARGE_UNKNOWN">Charge Unknown</option>
                  <option value="RECONCILED">Reconciled</option>
                </select>
                <a
                  href={`/api/admin/ledger?format=csv${billingFilter ? `&billingStatus=${billingFilter}` : ""}`}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium"
                >
                  <Download className="h-3.5 w-3.5" /> CSV
                </a>
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-3">Ref / Order</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3">Error Code</th>
                    <th className="py-2 pr-3">Billing</th>
                    <th className="py-2 pr-3">Charged</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledger.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-mono">{r.request_ref || r.id}</td>
                      <td className="py-2 pr-3">{r.request_status}</td>
                      <td className="py-2 pr-3 font-mono">{r.internal_error_code || "—"}</td>
                      <td className="py-2 pr-3">{r.billing_status}</td>
                      <td className="py-2 pr-3">{r.provider_charged === null ? "Unknown" : r.provider_charged ? "Yes" : "No"}</td>
                      <td className="py-2">
                        {r.billing_status === "CHARGE_UNKNOWN" ? (
                          <div className="flex gap-1">
                            <button onClick={() => void reconcileRow(r.id, "CHARGED")} className="rounded border px-2 py-0.5 text-[10px]">Charged</button>
                            <button onClick={() => void reconcileRow(r.id, "UNCHARGED")} className="rounded border px-2 py-0.5 text-[10px]">Uncharged</button>
                          </div>
                        ) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 7: API ACTIVITY LOGS */}
        {tab === "logs" && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                placeholder="Search request ref, order ID, error code..."
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                className="w-full max-w-xs rounded-lg border border-slate-200 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <a
                href={`/api/admin/activity-logs?format=csv${logSearch ? `&search=${encodeURIComponent(logSearch)}` : ""}`}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium"
              >
                <Download className="h-3.5 w-3.5" /> Export Logs CSV
              </a>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-3">Request ID</th>
                    <th className="py-2 pr-3">Provider</th>
                    <th className="py-2 pr-3">HTTP</th>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Duration</th>
                    <th className="py-2 pr-3">Charge</th>
                    <th className="py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activityLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-2 pr-3 font-mono">{l.request_ref}</td>
                      <td className="py-2 pr-3">{l.provider_name}</td>
                      <td className="py-2 pr-3">{l.http_status ?? "—"}</td>
                      <td className="py-2 pr-3 font-mono">{l.internal_error_code || l.provider_message_code || "OK"}</td>
                      <td className="py-2 pr-3">{l.duration_ms} ms</td>
                      <td className="py-2 pr-3">{l.billing_status}</td>
                      <td className="py-2 text-slate-500">{formatDateTime(l.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 8: ERROR INTELLIGENCE */}
        {tab === "errors" && data && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Classified Error Intelligence</h2>
            {data.errorBreakdown.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">No classified errors recorded in this period.</p>
            ) : (
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.errorBreakdown.map((e) => (
                  <div key={e.error_code} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-semibold text-red-700">{e.error_code}</span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-bold dark:bg-slate-800">{e.count}</span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{e.sample_message}</p>
                    <p className="mt-1 text-[10px] text-slate-400">Last seen: {formatDateTime(e.last_seen_at)}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 9: ANALYTICS */}
        {tab === "analytics" && data && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Charged Calls", val: data.metrics.chargedRequests, icon: Coins },
              { label: "Uncharged Calls", val: data.metrics.unchargedRequests, icon: Activity },
              { label: "Unknown Billing", val: data.metrics.unknownChargeRequests, icon: HelpCircle },
              { label: "Duplicates Saved", val: data.metrics.duplicatesPrevented, icon: ShieldCheck },
            ].map((m) => (
              <div key={m.label} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>{m.label}</span>
                  <m.icon className="h-4 w-4 text-blue-600" />
                </div>
                <div className="mt-1 text-xl font-bold">{m.val}</div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 10: ALERTS & NOTIFICATIONS */}
        {tab === "alerts" && data && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">Deduplicated Incident Alerts</h2>
            {data.activeIncidents.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">No incident alerts triggered.</p>
            ) : (
              <div className="mt-3 space-y-2 text-xs">
                {data.activeIncidents.map((inc) => (
                  <div key={inc.id} className="flex flex-col gap-1 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
                    <div>
                      <span className="font-semibold">{inc.category}</span> · {inc.last_message}
                      <div className="text-[10px] text-slate-400">Occurrences: {inc.occurrence_count} · Last: {formatDateTime(inc.last_notified_at)}</div>
                    </div>
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", inc.is_resolved ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700")}>
                      {inc.is_resolved ? "RESOLVED" : inc.severity}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 11: SETTINGS */}
        {tab === "settings" && (
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-sm font-semibold">API Configuration &amp; Health Probes</h2>
            <p className="text-xs text-slate-500">
              Manage provider credentials, SSRF allowlists, timeouts, and retry limits in API Configuration.
            </p>
            <div className="flex flex-wrap gap-2">
              <Link href="/admin/api-config" className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-700">
                Open API Configuration
              </Link>
              <a href="/api/health/ready" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium">
                Check Readiness Probe
              </a>
              <a href="/api/health/live" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium">
                Check Liveness Probe
              </a>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
