import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";
import { getActiveDatayugeConfig } from "@/lib/verification-service";
import { getProviderWalletState } from "@/lib/billing-service";
import { getProviderCircuitStatus, getInFlightCount } from "@/lib/resilience";

export async function GET(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const daysParam = Math.min(Math.max(Number(url.searchParams.get("days") || 30), 1), 365);
  const sinceIso = new Date(Date.now() - daysParam * 86400 * 1000).toISOString();

  const db = getDb();
  const cfg = getActiveDatayugeConfig();
  const circuit = getProviderCircuitStatus(cfg.providerName);
  const providerWallet = getProviderWalletState(cfg.providerName);

  const ledgerStats = db
    .prepare(`
      SELECT
        COUNT(*) as total_requests,
        SUM(CASE WHEN request_status = 'SUCCESS' THEN 1 ELSE 0 END) as successful_requests,
        SUM(CASE WHEN request_status = 'FAILED' THEN 1 ELSE 0 END) as failed_requests,
        SUM(CASE WHEN billing_status = 'CHARGED' THEN 1 ELSE 0 END) as charged_requests,
        SUM(CASE WHEN billing_status = 'UNCHARGED' THEN 1 ELSE 0 END) as uncharged_requests,
        SUM(CASE WHEN billing_status = 'PENDING' THEN 1 ELSE 0 END) as pending_requests,
        SUM(CASE WHEN billing_status = 'CHARGE_UNKNOWN' THEN 1 ELSE 0 END) as unknown_charge_requests,
        SUM(CASE WHEN billing_status = 'RECONCILED' THEN 1 ELSE 0 END) as reconciled_requests,
        SUM(CASE WHEN billing_status = 'REFUNDED' THEN 1 ELSE 0 END) as refunded_requests,
        COALESCE(SUM(CASE WHEN provider_charge_paise IS NOT NULL THEN provider_charge_paise ELSE 0 END), 0) as confirmed_provider_expense_paise,
        COALESCE(SUM(CASE WHEN billing_status IN ('CHARGED','RECONCILED') AND provider_charge_paise IS NULL THEN COALESCE(estimated_cost_paise, 0) ELSE 0 END), 0) as estimated_provider_expense_paise,
        COALESCE(SUM(customer_charge_paise), 0) as customer_revenue_paise,
        ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END)) as avg_response_ms
      FROM api_transaction_ledger
      WHERE created_at >= ?
    `)
    .get(sinceIso) as Record<string, number | null>;

  const cacheStats = db
    .prepare(`
      SELECT
        SUM(CASE WHEN is_cached = 1 THEN 1 ELSE 0 END) as cache_hits,
        SUM(CASE WHEN is_cached = 0 THEN 1 ELSE 0 END) as cache_misses,
        SUM(CASE WHEN is_duplicate_saved = 1 THEN 1 ELSE 0 END) as duplicates_prevented
      FROM api_usage_logs
      WHERE created_at >= ?
    `)
    .get(sinceIso) as Record<string, number | null>;

  const errorBreakdown = db
    .prepare(`
      SELECT COALESCE(internal_error_code, 'UNKNOWN_PROVIDER_ERROR') as error_code,
             COUNT(*) as count,
             MAX(created_at) as last_seen_at,
             MAX(admin_message) as sample_message
      FROM api_transaction_ledger
      WHERE request_status = 'FAILED' AND created_at >= ?
      GROUP BY COALESCE(internal_error_code, 'UNKNOWN_PROVIDER_ERROR')
      ORDER BY count DESC
      LIMIT 12
    `)
    .all(sinceIso);

  const billingConfigs = db
    .prepare("SELECT * FROM api_billing_configs ORDER BY provider_name ASC, api_service ASC")
    .all();

  const customerWallets = db
    .prepare(`
      SELECT w.*, a.name as agency_name, a.code as agency_code
      FROM customer_wallets w
      LEFT JOIN agencies a ON a.id = w.agency_id
      ORDER BY a.name ASC
    `)
    .all();

  const activeIncidents = db
    .prepare(`
      SELECT * FROM notification_incidents
      ORDER BY is_resolved ASC, last_notified_at DESC
      LIMIT 10
    `)
    .all();

  const totalLedger = Number(ledgerStats.total_requests || 0);
  const okLedger = Number(ledgerStats.successful_requests || 0);
  const successRatePct = totalLedger > 0 ? Number(((okLedger / totalLedger) * 100).toFixed(1)) : 0;

  const maskedKey = cfg.apiKey ? `••••••••••••${cfg.apiKey.slice(-4)}` : "Not Configured";

  return NextResponse.json({
    generatedAt: nowIso(),
    windowDays: daysParam,
    provider: {
      name: cfg.providerName,
      version: cfg.apiVersion,
      mode: cfg.demoMode ? "DEMO" : "LIVE",
      isEnabled: cfg.isEnabled,
      hasApiKey: Boolean(cfg.apiKey),
      apiKeyMasked: maskedKey,
      circuitOpen: circuit.isOpen,
      consecutiveFailures: circuit.consecutiveFailures,
      circuitLastError: circuit.lastErrorCode,
      inFlightRequests: getInFlightCount(),
    },
    providerWallet,
    customerWallets,
    metrics: {
      totalRequests: totalLedger,
      successfulRequests: okLedger,
      failedRequests: Number(ledgerStats.failed_requests || 0),
      chargedRequests: Number(ledgerStats.charged_requests || 0),
      unchargedRequests: Number(ledgerStats.uncharged_requests || 0),
      pendingRequests: Number(ledgerStats.pending_requests || 0),
      unknownChargeRequests: Number(ledgerStats.unknown_charge_requests || 0),
      reconciledRequests: Number(ledgerStats.reconciled_requests || 0),
      refundedRequests: Number(ledgerStats.refunded_requests || 0),
      confirmedProviderExpensePaise: Number(ledgerStats.confirmed_provider_expense_paise || 0),
      estimatedProviderExpensePaise: Number(ledgerStats.estimated_provider_expense_paise || 0),
      customerRevenuePaise: Number(ledgerStats.customer_revenue_paise || 0),
      avgResponseMs: Number(ledgerStats.avg_response_ms || 0),
      successRatePct,
      cacheHits: Number(cacheStats.cache_hits || 0),
      cacheMisses: Number(cacheStats.cache_misses || 0),
      duplicatesPrevented: Number(cacheStats.duplicates_prevented || 0),
    },
    errorBreakdown,
    billingConfigs,
    activeIncidents,
  });
}
