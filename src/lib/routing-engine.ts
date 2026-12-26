/**
 * Centralized Multi-Provider Smart API Routing & Safe Failover Engine
 *
 * Supports 6 routing modes:
 *  - PRIMARY
 *  - LOWEST_COST
 *  - FASTEST_RESPONSE
 *  - HIGHEST_RELIABILITY
 *  - MANUAL
 *  - AUTO_FAILOVER
 *
 * Safety Rule:
 * NEVER automatically failover a request whose billing status is CHARGED,
 * CHARGE_UNKNOWN, or PENDING (e.g., ambiguous timeout). Only confirmed
 * UNCHARGED failures are eligible for automatic failover.
 */

import { getDb, newId, nowIso } from "./db";
import type { BillingStatus } from "./response-normalizer";
import type { InternalErrorCode } from "./error-classifier";
import { getProviderCircuitStatus } from "./resilience";

export type RoutingMode =
  | "PRIMARY"
  | "LOWEST_COST"
  | "FASTEST_RESPONSE"
  | "HIGHEST_RELIABILITY"
  | "MANUAL"
  | "AUTO_FAILOVER";

export type ProviderHealthStatus =
  | "CONNECTED"
  | "DISCONNECTED"
  | "INVALID_CREDENTIALS"
  | "LOW_BALANCE"
  | "INSUFFICIENT_BALANCE"
  | "RATE_LIMITED"
  | "DEGRADED"
  | "TEMPORARILY_UNAVAILABLE"
  | "STATUS_UNKNOWN";

export interface ProviderCandidate {
  providerName: string;
  displayName: string;
  isEnabled: boolean;
  hasApiKey: boolean;
  isPaused: boolean;
  supportedServices: string[];
  priority: number;
  unitCostPaise: number | null;
  avgResponseMs: number;
  successRatePct: number;
  circuitOpen: boolean;
  healthStatus: ProviderHealthStatus;
  balancePaise: number | null;
  lowBalanceThresholdPaise: number | null;
}

export interface RoutingRule {
  id: string;
  apiService: string;
  routingMode: RoutingMode;
  primaryProvider: string;
  fallbackProviders: string[];
  autoFailoverEnabled: boolean;
  maxFailoverAttempts: number;
  allowFailoverOnlyUncharged: boolean;
}

/**
 * Derives an accurate, honest provider health status from live telemetry.
 * Never fabricates a CONNECTED status when credentials or checks are missing.
 */
export function deriveProviderHealthStatus(params: {
  isEnabled: boolean;
  hasApiKey: boolean;
  demoMode: boolean;
  lastErrorCode: string | null;
  lastHealthStatus: string | null;
  circuitOpen: boolean;
  successRatePct: number;
  totalRecentRequests: number;
  balancePaise: number | null;
  lowBalanceThresholdPaise: number | null;
}): ProviderHealthStatus {
  if (!params.isEnabled && !params.demoMode) return "DISCONNECTED";
  if (!params.hasApiKey && !params.demoMode) return "INVALID_CREDENTIALS";
  if (params.circuitOpen) return "TEMPORARILY_UNAVAILABLE";

  if (
    params.lastErrorCode === "INVALID_API_KEY" ||
    params.lastErrorCode === "MISSING_API_KEY" ||
    params.lastErrorCode === "IP_RESTRICTION" ||
    params.lastErrorCode === "API_PERMISSION_DENIED"
  ) {
    return "INVALID_CREDENTIALS";
  }

  if (
    params.lastErrorCode === "PROVIDER_INSUFFICIENT_BALANCE" ||
    params.lastErrorCode === "TRIAL_CREDITS_EXHAUSTED"
  ) {
    return "INSUFFICIENT_BALANCE";
  }

  if (params.lastErrorCode === "RATE_LIMIT_EXCEEDED") {
    return "RATE_LIMITED";
  }

  if (
    params.balancePaise !== null &&
    params.lowBalanceThresholdPaise !== null &&
    params.balancePaise <= params.lowBalanceThresholdPaise
  ) {
    return "LOW_BALANCE";
  }

  if (params.totalRecentRequests >= 5 && params.successRatePct < 60) {
    return "DEGRADED";
  }

  if (params.lastHealthStatus === "CONNECTED" || params.lastHealthStatus === "CONFIGURED") {
    return "CONNECTED";
  }
  if (params.demoMode) return "STATUS_UNKNOWN";
  return params.totalRecentRequests > 0 && params.successRatePct >= 60 ? "CONNECTED" : "STATUS_UNKNOWN";
}

/**
 * Pure deterministic selection function for testing & runtime routing.
 */
export function selectOrderedProviders(
  candidates: ProviderCandidate[],
  rule: RoutingRule,
  requestedService = "operator-lookup"
): ProviderCandidate[] {
  const eligible = candidates.filter((c) => {
    if (!c.isEnabled || !c.hasApiKey || c.isPaused) return false;
    if (c.circuitOpen) return false;
    if (c.healthStatus === "INVALID_CREDENTIALS" || c.healthStatus === "INSUFFICIENT_BALANCE") {
      return false;
    }
    return c.supportedServices.includes(requestedService) || c.supportedServices.includes("operator-lookup");
  });

  if (eligible.length === 0) return [];

  if (rule.routingMode === "PRIMARY" || rule.routingMode === "MANUAL") {
    const primary = eligible.find((c) => c.providerName === rule.primaryProvider);
    if (!primary) return eligible.sort((a, b) => a.priority - b.priority).slice(0, 1);
    if (!rule.autoFailoverEnabled) return [primary];
    const fallbacks = rule.fallbackProviders
      .map((name) => eligible.find((c) => c.providerName === name && name !== rule.primaryProvider))
      .filter((x): x is ProviderCandidate => Boolean(x));
    return [primary, ...fallbacks].slice(0, 1 + Math.max(0, rule.maxFailoverAttempts));
  }

  if (rule.routingMode === "LOWEST_COST") {
    return [...eligible].sort((a, b) => {
      const ca = a.unitCostPaise ?? Number.MAX_SAFE_INTEGER;
      const cb = b.unitCostPaise ?? Number.MAX_SAFE_INTEGER;
      if (ca !== cb) return ca - cb;
      return a.priority - b.priority;
    });
  }

  if (rule.routingMode === "FASTEST_RESPONSE") {
    return [...eligible].sort((a, b) => {
      const ta = a.avgResponseMs > 0 ? a.avgResponseMs : Number.MAX_SAFE_INTEGER;
      const tb = b.avgResponseMs > 0 ? b.avgResponseMs : Number.MAX_SAFE_INTEGER;
      if (ta !== tb) return ta - tb;
      return a.priority - b.priority;
    });
  }

  if (rule.routingMode === "HIGHEST_RELIABILITY") {
    return [...eligible].sort((a, b) => {
      if (b.successRatePct !== a.successRatePct) return b.successRatePct - a.successRatePct;
      return a.priority - b.priority;
    });
  }

  // AUTO_FAILOVER: primary first, then configured fallbacks, then remaining by priority
  const primary = eligible.find((c) => c.providerName === rule.primaryProvider);
  const fallbackSet = new Set(rule.fallbackProviders);
  const ordered: ProviderCandidate[] = [];
  if (primary) ordered.push(primary);
  for (const fb of rule.fallbackProviders) {
    const match = eligible.find((c) => c.providerName === fb && c.providerName !== rule.primaryProvider);
    if (match) ordered.push(match);
  }
  const rest = eligible
    .filter((c) => c.providerName !== rule.primaryProvider && !fallbackSet.has(c.providerName))
    .sort((a, b) => a.priority - b.priority);
  return [...ordered, ...rest].slice(0, 1 + Math.max(0, rule.maxFailoverAttempts));
}

const SAFE_UNCHARGED_FAILOVER_CODES = new Set<string>([
  "RATE_LIMIT_EXCEEDED",
  "INVALID_API_KEY",
  "MISSING_API_KEY",
  "IP_RESTRICTION",
  "API_PERMISSION_DENIED",
  "API_SUBSCRIPTION_UNAVAILABLE",
  "PROVIDER_INSUFFICIENT_BALANCE",
  "TRIAL_CREDITS_EXHAUSTED",
  "PROVIDER_UNAVAILABLE",
  "API_SERVICE_PAUSED",
]);

/**
 * Gatekeeper that prevents double-charging during automatic failover.
 * Returns true ONLY if the previous provider failure is confirmed UNCHARGED
 * and not an ambiguous timeout or possibly-charged call.
 */
export function canFailoverSafely(params: {
  billingStatus: BillingStatus;
  errorCode: InternalErrorCode | string | null;
  providerCharged: boolean | null;
  autoFailoverEnabled: boolean;
  allowFailoverOnlyUncharged: boolean;
}): { allowed: boolean; reason: string } {
  if (!params.autoFailoverEnabled) {
    return { allowed: false, reason: "Automatic failover is disabled in Smart Routing settings." };
  }
  if (params.providerCharged === true || params.billingStatus === "CHARGED") {
    return { allowed: false, reason: "Blocked: primary provider confirmed the request was charged." };
  }
  if (
    params.allowFailoverOnlyUncharged &&
    (params.billingStatus === "CHARGE_UNKNOWN" ||
      params.billingStatus === "PENDING" ||
      params.errorCode === "REQUEST_TIMEOUT")
  ) {
    return {
      allowed: false,
      reason: "Blocked: billing status is unknown or request timed out; reconcile before retrying on another provider.",
    };
  }
  if (!params.errorCode || !SAFE_UNCHARGED_FAILOVER_CODES.has(params.errorCode)) {
    return {
      allowed: false,
      reason: `Blocked: error code "${params.errorCode || "NONE"}" is not approved for automatic failover.`,
    };
  }
  return { allowed: true, reason: "Confirmed uncharged failure eligible for safe failover." };
}

export function getRoutingRule(apiService = "operator-lookup"): RoutingRule {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM api_routing_rules WHERE api_service = ?")
    .get(apiService) as Record<string, unknown> | undefined;

  if (!row) {
    return {
      id: "route_operator_lookup",
      apiService,
      routingMode: "PRIMARY",
      primaryProvider: "way2api",
      fallbackProviders: [],
      autoFailoverEnabled: false,
      maxFailoverAttempts: 1,
      allowFailoverOnlyUncharged: true,
    };
  }

  let fallbacks: string[] = [];
  try {
    const parsed = JSON.parse(String(row.fallback_providers_json || "[]"));
    if (Array.isArray(parsed)) fallbacks = parsed.map(String);
  } catch {
    fallbacks = [];
  }

  return {
    id: String(row.id),
    apiService: String(row.api_service),
    routingMode: String(row.routing_mode || "PRIMARY") as RoutingMode,
    primaryProvider: String(row.primary_provider || "way2api"),
    fallbackProviders: fallbacks,
    autoFailoverEnabled: Boolean(row.auto_failover_enabled),
    maxFailoverAttempts: Number(row.max_failover_attempts ?? 1),
    allowFailoverOnlyUncharged: Boolean(row.allow_failover_only_uncharged ?? 1),
  };
}

export function recordFailoverEvent(params: {
  requestId: string;
  requestRef?: string | null;
  apiService: string;
  fromProvider: string;
  toProvider: string;
  reasonCode: string;
  fromBillingStatus: string;
  toStatus: string;
  durationMs: number;
}) {
  try {
    const db = getDb();
    db.prepare(`
      INSERT INTO api_failover_events (
        id, request_id, request_ref, api_service, from_provider, to_provider,
        reason_code, from_billing_status, to_status, duration_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newId("fov"),
      params.requestId,
      params.requestRef || null,
      params.apiService,
      params.fromProvider,
      params.toProvider,
      params.reasonCode,
      params.fromBillingStatus,
      params.toStatus,
      params.durationMs,
      nowIso()
    );
  } catch (err) {
    console.error("[failover_event_error]", err);
  }
}

export function getProviderHealthSnapshot(providerName: string) {
  const circuit = getProviderCircuitStatus(providerName);
  const db = getDb();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const stats = db
    .prepare(`
      SELECT COUNT(*) as total,
             SUM(CASE WHEN request_status = 'SUCCESS' THEN 1 ELSE 0 END) as ok,
             ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END)) as avg_ms
      FROM api_transaction_ledger
      WHERE provider_name = ? AND created_at >= ?
    `)
    .get(providerName, since) as { total: number; ok: number | null; avg_ms: number | null };

  const lastErr = db
    .prepare(`
      SELECT internal_error_code FROM api_transaction_ledger
      WHERE provider_name = ? AND request_status = 'FAILED'
      ORDER BY created_at DESC LIMIT 1
    `)
    .get(providerName) as { internal_error_code: string | null } | undefined;

  const total = Number(stats.total || 0);
  const ok = Number(stats.ok || 0);
  return {
    circuitOpen: circuit.isOpen,
    consecutiveFailures: circuit.consecutiveFailures,
    totalRecentRequests: total,
    successRatePct: total > 0 ? Number(((ok / total) * 100).toFixed(1)) : 0,
    avgResponseMs: Number(stats.avg_ms || 0),
    lastErrorCode: lastErr?.internal_error_code || null,
  };
}
