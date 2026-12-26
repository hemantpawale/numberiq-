import { getDb, newId, nowIso } from "./db";
import { decryptSecret, generateRefCode } from "./crypto";
import { normalizeIndianMobile } from "./phone";
import {
  executeOperatorLookup,
  type DatayugeVersion,
  type ProviderConfigRuntime,
} from "./datayuge";
import { executeWay2ApiLookup } from "./way2api";
import { executeNumverifyLookup } from "./numverify";
import { executeOfflineValidationLookup } from "./libphonenumber-adapter";
import {
  checkCustomerWalletCredits,
  checkDailySpendLimit,
  emitIncidentAlert,
  getEndpointBillingConfig,
  recordCustomerWalletMovement,
  recordLedgerEntry,
  resolveIncident,
} from "./billing-service";
import { classifyProviderError } from "./error-classifier";
import { runWithInFlightDedupe } from "./resilience";
import type { BillingStatus } from "./response-normalizer";

export type ActiveProviderId = "datayuge" | "way2api" | "numverify" | "libphonenumber";

export function getActiveProviderName(): ActiveProviderId {
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value_json FROM application_settings WHERE key = 'active_operator_provider'")
      .get() as { value_json: string } | undefined;
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json);
      if (parsed === "way2api" || parsed === "numverify" || parsed === "libphonenumber" || parsed === "datayuge") {
        return parsed;
      }
    }
  } catch {
    // Fallback to default provider
  }
  const envDefault = (process.env.DEFAULT_API_PROVIDER || process.env.ACTIVE_OPERATOR_PROVIDER || "").toLowerCase();
  if (envDefault === "way2api" || envDefault === "numverify" || envDefault === "libphonenumber") {
    return envDefault;
  }
  return "datayuge";
}

interface ProviderRow {
  provider_name: string;
  api_type: string;
  api_version: DatayugeVersion;
  base_url: string;
  api_path: string | null;
  api_key_encrypted: string | null;
  http_method: string;
  timeout_ms: number;
  max_concurrency: number;
  rate_limit_per_minute: number;
  max_daily_requests: number;
  max_monthly_requests: number;
  retry_limit: number;
  cache_duration_hours: number;
  estimated_cost_per_req: number;
  is_enabled: number;
  demo_mode: number;
}

export function getProviderConfigByName(providerName: ActiveProviderId): ProviderConfigRuntime & {
  cacheDurationHours: number;
  maxDailyRequests: number;
  maxMonthlyRequests: number;
  estimatedCostPerReq: number;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM provider_configurations WHERE provider_name = ?")
    .get(providerName) as ProviderRow | undefined;

  if (!row) {
    return {
      providerName,
      apiVersion: providerName === "way2api" ? "V1" : "V4",
      baseUrl: providerName === "way2api" ? "https://app.way2api.com" : "https://api.datayuge.com",
      apiPath: providerName === "way2api" ? "/api/v1/operator-circle/check" : null,
      apiKey: null,
      httpMethod: providerName === "way2api" ? "POST" : "GET",
      timeoutMs: 30000,
      maxConcurrency: providerName === "way2api" ? 3 : 5,
      rateLimitPerMinute: providerName === "way2api" ? 5000 : 120,
      retryLimit: providerName === "way2api" ? 1000 : 3,
      demoMode: true,
      isEnabled: false,
      cacheDurationHours: 168,
      maxDailyRequests: 10000,
      maxMonthlyRequests: providerName === "way2api" ? 300000 : 250000,
      estimatedCostPerReq: 0,
    };
  }

  let apiKey: string | null = null;
  if (row.api_key_encrypted) {
    try {
      apiKey = decryptSecret(row.api_key_encrypted);
    } catch {
      apiKey = null;
    }
  }
  // Always fall back ONLY to this provider's own environment variable (NEVER cross-contaminate keys!)
  if (!apiKey) {
    if (providerName === "datayuge" && process.env.DATAYUGE_API_KEY?.trim()) {
      apiKey = process.env.DATAYUGE_API_KEY.trim();
    } else if (providerName === "way2api" && process.env.WAY2API_API_KEY?.trim()) {
      apiKey = process.env.WAY2API_API_KEY.trim();
    } else if (providerName === "numverify" && process.env.NUMVERIFY_API_KEY?.trim()) {
      apiKey = process.env.NUMVERIFY_API_KEY.trim();
    }
  }

  return {
    providerName: row.provider_name,
    apiVersion: row.api_version === "V1" ? "V1" : "V4",
    baseUrl:
      row.base_url ||
      (providerName === "way2api"
        ? "https://app.way2api.com"
        : providerName === "numverify"
          ? "https://apilayer.net/api"
          : providerName === "libphonenumber"
            ? "https://offline.local"
            : "https://api.datayuge.com"),
    apiPath:
      row.api_path ||
      (providerName === "way2api"
        ? "/api/v1/operator-circle/check"
        : providerName === "numverify"
          ? "/validate"
          : providerName === "libphonenumber"
            ? "/validate"
            : process.env.DATAYUGE_API_PATH || null),
    apiKey,
    httpMethod: row.http_method || (providerName === "way2api" ? "POST" : "GET"),
    timeoutMs: row.timeout_ms || 30000,
    maxConcurrency: row.max_concurrency || (providerName === "way2api" ? 3 : 5),
    rateLimitPerMinute: row.rate_limit_per_minute || (providerName === "way2api" ? 5000 : 120),
    retryLimit: row.retry_limit ?? (providerName === "way2api" ? 1000 : 3),
    demoMode: Boolean(row.demo_mode),
    isEnabled: Boolean(row.is_enabled),
    cacheDurationHours: row.cache_duration_hours ?? 168,
    maxDailyRequests: row.max_daily_requests ?? 10000,
    maxMonthlyRequests: row.max_monthly_requests ?? (providerName === "way2api" ? 300000 : 250000),
    estimatedCostPerReq: row.estimated_cost_per_req ?? 0,
  };
}

/**
 * Returns the configuration for the single currently active operator provider.
 * Never returns both providers for execution.
 */
export function getActiveDatayugeConfig() {
  const active = getActiveProviderName();
  return getProviderConfigByName(active);
}

export function getActiveProviderLabel(): string {
  const cfg = getActiveDatayugeConfig();
  if (cfg.providerName === "libphonenumber") {
    return "libphonenumber · Offline";
  }
  if (cfg.demoMode) {
    if (cfg.providerName === "way2api") return "Demo · Way2API";
    if (cfg.providerName === "numverify") return "Demo · Numverify";
    return "Demo Mode";
  }
  if (!cfg.isEnabled || !cfg.apiKey) {
    return "Not Configured";
  }
  if (cfg.providerName === "way2api") {
    return "Way2API · Live";
  }
  if (cfg.providerName === "numverify") {
    return "Numverify · Live";
  }
  return `Datayuge · ${cfg.apiVersion}`;
}

export function checkQuotaExceeded(agencyId: string | null): {
  exceeded: boolean;
  reason?: string;
} {
  const db = getDb();
  const cfg = getActiveDatayugeConfig();
  if (cfg.demoMode) return { exceeded: false };

  const todayPrefix = nowIso().slice(0, 10);
  const monthPrefix = nowIso().slice(0, 7);

  const globalToday = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM api_usage_logs WHERE lookup_mode = 'LIVE' AND is_cached = 0 AND created_at LIKE ?"
      )
      .get(`${todayPrefix}%`) as { c: number }
  ).c;

  if (globalToday >= cfg.maxDailyRequests) {
    return {
      exceeded: true,
      reason: `Global daily API limit reached (${globalToday}/${cfg.maxDailyRequests}).`,
    };
  }

  const globalMonth = (
    db
      .prepare(
        "SELECT COUNT(*) as c FROM api_usage_logs WHERE lookup_mode = 'LIVE' AND is_cached = 0 AND created_at LIKE ?"
      )
      .get(`${monthPrefix}%`) as { c: number }
  ).c;

  if (globalMonth >= cfg.maxMonthlyRequests) {
    return {
      exceeded: true,
      reason: `Global monthly API limit reached (${globalMonth}/${cfg.maxMonthlyRequests}).`,
    };
  }

  if (agencyId) {
    const agency = db
      .prepare("SELECT daily_request_limit, monthly_request_limit FROM agencies WHERE id = ?")
      .get(agencyId) as { daily_request_limit: number; monthly_request_limit: number } | undefined;

    if (agency) {
      const agencyToday = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM api_usage_logs WHERE agency_id = ? AND lookup_mode = 'LIVE' AND is_cached = 0 AND created_at LIKE ?"
          )
          .get(agencyId, `${todayPrefix}%`) as { c: number }
      ).c;

      if (agencyToday >= agency.daily_request_limit) {
        return {
          exceeded: true,
          reason: `Agency daily request limit reached (${agencyToday}/${agency.daily_request_limit}).`,
        };
      }
    }
  }

  return { exceeded: false };
}

export interface PerformLookupOutput {
  requestId: string;
  requestRef: string;
  originalNumber: string;
  normalizedNumber: string | null;
  country: string;
  formatValid: boolean;
  validationError: string | null;
  status: "SUCCESS" | "FAILED" | "INVALID" | "CACHED";
  rawOperator: string | null;
  normalizedOperator: string;
  telecomCircle: string;
  numberType: string;
  mnpStatus: string;
  providerOrderId: string | null;
  providerName: string;
  apiVersion: string;
  lookupMode: "DEMO" | "LIVE";
  isCached: boolean;
  processingMs: number;
  verifiedAt: string;
  errorCode: string | null;
  errorMessage: string | null;
  userMessage?: string | null;
  adminMessage?: string | null;
  billingStatus?: BillingStatus;
  providerCharged?: boolean | null;
  requiresReconciliation?: boolean;
  deduplicated?: boolean;
  rawResponse?: Record<string, unknown> | null;
  previousVerification?: {
    verifiedAt: string;
    normalizedOperator: string;
    telecomCircle: string;
    status: string;
  } | null;
}

export async function performSingleVerification(params: {
  rawInput: string;
  userId?: string | null;
  agencyId?: string | null;
  jobId?: string | null;
  customerRef?: string | null;
  customerName?: string | null;
  forceRefresh?: boolean;
  includeRawResponse?: boolean;
  saveToContacts?: boolean;
}): Promise<PerformLookupOutput> {
  const db = getDb();
  const cfg = getActiveDatayugeConfig();
  const requestId = newId("req");
  const requestRef = generateRefCode("NIQ");
  const ts = nowIso();

  const norm = normalizeIndianMobile(params.rawInput);

  if (!norm.isValid || !norm.normalized) {
    db.prepare(`
      INSERT INTO verification_requests (
        id, request_ref, agency_id, user_id, job_id, customer_ref, customer_name,
        original_input, normalized_number, country_code, format_valid, validation_error,
        lookup_mode, provider_name, api_version, force_refresh, status, is_cached,
        processing_ms, error_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?, ?, ?, 'INVALID', 0, 1, ?, ?)
    `).run(
      requestId,
      requestRef,
      params.agencyId || null,
      params.userId || null,
      params.jobId || null,
      params.customerRef || null,
      params.customerName || null,
      norm.original,
      norm.countryCode,
      norm.error,
      cfg.demoMode ? "DEMO" : "LIVE",
      cfg.providerName,
      cfg.apiVersion,
      params.forceRefresh ? 1 : 0,
      norm.error,
      ts
    );

    return {
      requestId,
      requestRef,
      originalNumber: norm.original,
      normalizedNumber: null,
      country: norm.countryCode === "UNSUPPORTED" ? "Unsupported" : "India (+91)",
      formatValid: false,
      validationError: norm.error,
      status: "INVALID",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      providerOrderId: null,
      providerName: cfg.providerName,
      apiVersion: cfg.apiVersion,
      lookupMode: cfg.demoMode ? "DEMO" : "LIVE",
      isCached: false,
      processingMs: 1,
      verifiedAt: ts,
      errorCode: "INVALID_FORMAT",
      errorMessage: norm.error,
      rawResponse: null,
      previousVerification: null,
    };
  }

  // Find most recent previous verification for history hint
  const prevRow = db
    .prepare(`
      SELECT verified_at, normalized_operator, telecom_circle, status, raw_operator,
             provider_name, api_version, lookup_mode, fresh_until, raw_response_json, mnp_status
      FROM verification_results
      WHERE normalized_number = ?
      ORDER BY verified_at DESC
      LIMIT 1
    `)
    .get(norm.normalized) as
    | {
        verified_at: string;
        normalized_operator: string;
        telecom_circle: string;
        status: string;
        raw_operator: string | null;
        provider_name: string;
        api_version: string;
        lookup_mode: "DEMO" | "LIVE";
        fresh_until: string | null;
        raw_response_json: string | null;
        mnp_status: string;
      }
    | undefined;

  const previousVerification = prevRow
    ? {
        verifiedAt: prevRow.verified_at,
        normalizedOperator: prevRow.normalized_operator,
        telecomCircle: prevRow.telecom_circle,
        status: prevRow.status,
      }
    : null;

  // Check cache freshness (unless forceRefresh is requested)
  const expectedMode = cfg.demoMode ? "DEMO" : "LIVE";
  if (
    !params.forceRefresh &&
    prevRow &&
    prevRow.status === "SUCCESS" &&
    prevRow.lookup_mode === expectedMode &&
    prevRow.fresh_until &&
    new Date(prevRow.fresh_until).getTime() > Date.now()
  ) {
    db.prepare(`
      INSERT INTO verification_requests (
        id, request_ref, agency_id, user_id, job_id, customer_ref, customer_name,
        original_input, normalized_number, country_code, format_valid, lookup_mode,
        provider_name, api_version, force_refresh, status, is_cached, processing_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '+91', 1, ?, ?, ?, 0, 'CACHED', 1, 2, ?)
    `).run(
      requestId,
      requestRef,
      params.agencyId || null,
      params.userId || null,
      params.jobId || null,
      params.customerRef || null,
      params.customerName || null,
      norm.original,
      norm.normalized,
      prevRow.lookup_mode,
      prevRow.provider_name,
      prevRow.api_version,
      ts
    );

    db.prepare(`
      INSERT INTO verification_results (
        id, request_id, agency_id, normalized_number, original_number, raw_operator,
        normalized_operator, telecom_circle, mnp_status, country, format_valid, status,
        lookup_mode, provider_name, api_version, raw_response_json, is_cached, fresh_until, processing_ms, verified_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'India (+91)', 1, 'SUCCESS', ?, ?, ?, ?, 1, ?, 2, ?)
    `).run(
      newId("res"),
      requestId,
      params.agencyId || null,
      norm.normalized,
      norm.original,
      prevRow.raw_operator,
      prevRow.normalized_operator,
      prevRow.telecom_circle,
      prevRow.mnp_status || "Not Available",
      prevRow.lookup_mode,
      prevRow.provider_name,
      prevRow.api_version,
      prevRow.raw_response_json,
      prevRow.fresh_until,
      ts
    );

    db.prepare(`
      INSERT INTO api_usage_logs (
        id, agency_id, user_id, job_id, request_ref, provider_name, api_version,
        lookup_mode, http_status, duration_ms, success, is_cached, is_duplicate_saved,
        billable_estimate, estimated_cost, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 200, 2, 1, 1, 1, 0, 0, ?)
    `).run(
      newId("usg"),
      params.agencyId || null,
      params.userId || null,
      params.jobId || null,
      requestRef,
      prevRow.provider_name,
      prevRow.api_version,
      prevRow.lookup_mode,
      ts
    );

    return {
      requestId,
      requestRef,
      originalNumber: norm.original,
      normalizedNumber: norm.normalized,
      country: "India (+91)",
      formatValid: true,
      validationError: null,
      status: "CACHED",
      rawOperator: prevRow.raw_operator,
      normalizedOperator: prevRow.normalized_operator,
      telecomCircle: prevRow.telecom_circle,
      numberType: "Not Available",
      mnpStatus: prevRow.mnp_status || "Not Available",
      providerOrderId: null,
      providerName: prevRow.provider_name,
      apiVersion: prevRow.api_version,
      lookupMode: prevRow.lookup_mode,
      isCached: true,
      processingMs: 2,
      verifiedAt: ts,
      errorCode: null,
      errorMessage: null,
      rawResponse: params.includeRawResponse && prevRow.raw_response_json
        ? (JSON.parse(prevRow.raw_response_json) as Record<string, unknown>)
        : null,
      previousVerification,
    };
  }

  // Enforce quota limits before calling live provider
  const quota = checkQuotaExceeded(params.agencyId || null);
  if (quota.exceeded) {
    db.prepare(`
      INSERT INTO verification_requests (
        id, request_ref, agency_id, user_id, job_id, customer_ref, customer_name,
        original_input, normalized_number, country_code, format_valid, lookup_mode,
        provider_name, api_version, force_refresh, status, is_cached, processing_ms, error_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '+91', 1, ?, ?, ?, ?, 'FAILED', 0, 1, ?, ?)
    `).run(
      requestId,
      requestRef,
      params.agencyId || null,
      params.userId || null,
      params.jobId || null,
      params.customerRef || null,
      params.customerName || null,
      norm.original,
      norm.normalized,
      expectedMode,
      cfg.providerName,
      cfg.apiVersion,
      params.forceRefresh ? 1 : 0,
      quota.reason || "Quota exceeded",
      ts
    );

    return {
      requestId,
      requestRef,
      originalNumber: norm.original,
      normalizedNumber: norm.normalized,
      country: "India (+91)",
      formatValid: true,
      validationError: null,
      status: "FAILED",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      providerOrderId: null,
      providerName: cfg.providerName,
      apiVersion: cfg.apiVersion,
      lookupMode: expectedMode,
      isCached: false,
      processingMs: 1,
      verifiedAt: ts,
      errorCode: "QUOTA_EXCEEDED",
      errorMessage: quota.reason || "API quota exceeded",
      rawResponse: null,
      previousVerification,
    };
  }

  // Pre-flight 1: Check endpoint pause state (API Control Center)
  const apiService = cfg.providerName === "way2api" ? "operator-circle" : "operator-lookup";
  const billingCfg = getEndpointBillingConfig(cfg.providerName, apiService);
  if (!cfg.demoMode && billingCfg?.isPaused) {
    const classified = classifyProviderError({ providerName: cfg.providerName, isServicePaused: true });
    recordLedgerEntry({
      requestId,
      requestRef,
      userId: params.userId,
      agencyId: params.agencyId,
      providerName: cfg.providerName,
      apiService,
      lookupMode: expectedMode,
      requestStatus: "FAILED",
      internalErrorCode: classified.code,
      providerCharged: false,
      billingStatus: "UNCHARGED",
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      durationMs: 1,
    });
    return {
      requestId,
      requestRef,
      originalNumber: norm.original,
      normalizedNumber: norm.normalized,
      country: "India (+91)",
      formatValid: true,
      validationError: null,
      status: "FAILED",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      providerOrderId: null,
      providerName: cfg.providerName,
      apiVersion: cfg.apiVersion,
      lookupMode: expectedMode,
      isCached: false,
      processingMs: 1,
      verifiedAt: ts,
      errorCode: classified.code,
      errorMessage: classified.userMessage,
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      billingStatus: "UNCHARGED",
      providerCharged: false,
      rawResponse: null,
      previousVerification,
    };
  }

  // Pre-flight 2: Separate NumberIQ customer wallet check (only when enforce_balance is ON)
  if (!cfg.demoMode && billingCfg && billingCfg.customerUnitPricePaise > 0) {
    const walletCheck = checkCustomerWalletCredits(params.agencyId || null, billingCfg.customerUnitPricePaise);
    if (!walletCheck.allowed) {
      const classified = classifyProviderError({
        providerName: cfg.providerName,
        isCustomerCreditError: true,
        providerMessage: walletCheck.reason,
      });
      recordLedgerEntry({
        requestId,
        requestRef,
        userId: params.userId,
        agencyId: params.agencyId,
        providerName: cfg.providerName,
        apiService,
        lookupMode: expectedMode,
        requestStatus: "FAILED",
        internalErrorCode: classified.code,
        providerCharged: false,
        billingStatus: "UNCHARGED",
        userMessage: classified.userMessage,
        adminMessage: classified.adminMessage,
        durationMs: 1,
      });
      return {
        requestId,
        requestRef,
        originalNumber: norm.original,
        normalizedNumber: norm.normalized,
        country: "India (+91)",
        formatValid: true,
        validationError: null,
        status: "FAILED",
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        numberType: "Not Available",
        mnpStatus: "Not Available",
        providerOrderId: null,
        providerName: cfg.providerName,
        apiVersion: cfg.apiVersion,
        lookupMode: expectedMode,
        isCached: false,
        processingMs: 1,
        verifiedAt: ts,
        errorCode: classified.code,
        errorMessage: classified.userMessage,
        userMessage: classified.userMessage,
        adminMessage: classified.adminMessage,
        billingStatus: "UNCHARGED",
        providerCharged: false,
        rawResponse: null,
        previousVerification,
      };
    }
  }

  // Pre-flight 3: Check endpoint daily spend limit (paise)
  if (!cfg.demoMode) {
    const spendCheck = checkDailySpendLimit(cfg.providerName, apiService);
    if (spendCheck.exceeded) {
      const classified = classifyProviderError({
        providerName: cfg.providerName,
        isQuotaError: true,
        providerMessage: spendCheck.reason,
      });
      emitIncidentAlert({
        incidentKey: `daily_spend_limit:${cfg.providerName}:${apiService}`,
        category: "SPENDING_LIMIT",
        severity: "WARNING",
        title: "Daily Spending Limit Reached",
        message: spendCheck.reason || "Daily endpoint spending limit reached.",
        cooldownMinutes: 60,
      });
      return {
        requestId,
        requestRef,
        originalNumber: norm.original,
        normalizedNumber: norm.normalized,
        country: "India (+91)",
        formatValid: true,
        validationError: null,
        status: "FAILED",
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        numberType: "Not Available",
        mnpStatus: "Not Available",
        providerOrderId: null,
        providerName: cfg.providerName,
        apiVersion: cfg.apiVersion,
        lookupMode: expectedMode,
        isCached: false,
        processingMs: 1,
        verifiedAt: ts,
        errorCode: classified.code,
        errorMessage: classified.userMessage,
        userMessage: classified.userMessage,
        adminMessage: classified.adminMessage,
        billingStatus: "UNCHARGED",
        providerCharged: false,
        rawResponse: null,
        previousVerification,
      };
    }
  }

  // Execute strictly the single active provider (never both, never failover)
  // Wrapped with in-flight deduplication to prevent double-click / concurrent duplicate paid calls
  const dedupeKey = `${cfg.providerName}:${expectedMode}:${params.agencyId || "global"}:${norm.normalized}`;
  const { result: exec, deduplicated } = await runWithInFlightDedupe(dedupeKey, async () =>
    cfg.providerName === "way2api"
      ? executeWay2ApiLookup(norm.normalized!, {
          providerName: "way2api",
          baseUrl: cfg.baseUrl,
          apiPath: cfg.apiPath || "/api/v1/operator-circle/check",
          apiKey: cfg.apiKey,
          httpMethod: "POST",
          timeoutMs: cfg.timeoutMs,
          maxConcurrency: cfg.maxConcurrency,
          rateLimitPerMinute: cfg.rateLimitPerMinute,
          retryLimit: cfg.retryLimit,
          demoMode: cfg.demoMode,
          isEnabled: cfg.isEnabled,
        })
      : cfg.providerName === "numverify"
        ? executeNumverifyLookup(norm.normalized!, {
            providerName: "numverify",
            baseUrl: cfg.baseUrl || "https://apilayer.net/api",
            apiPath: cfg.apiPath || "/validate",
            apiKey: cfg.apiKey,
            accountType: (cfg.baseUrl || "").toLowerCase().includes("api.apilayer.com")
              ? "APILAYER_MARKETPLACE"
              : "DIRECT",
            countryCode: "IN",
            timeoutMs: cfg.timeoutMs,
            maxConcurrency: cfg.maxConcurrency,
            rateLimitPerMinute: cfg.rateLimitPerMinute,
            retryLimit: cfg.retryLimit,
            demoMode: cfg.demoMode,
            isEnabled: cfg.isEnabled,
          })
        : cfg.providerName === "libphonenumber"
          ? executeOfflineValidationLookup(norm.normalized!)
          : {
              ...(await executeOperatorLookup(norm.normalized!, cfg)),
              numberType: "Not Available",
              orderId: null as string | null,
              charged: null as boolean | null,
              providerMessageCode: null as string | null,
              userMessage: null as string | null,
              adminMessage: null as string | null,
              billingStatus: undefined as BillingStatus | undefined,
              requiresReconciliation: false,
            }
  );
  const status: "SUCCESS" | "FAILED" = exec.success ? "SUCCESS" : "FAILED";
  const freshUntil = exec.success
    ? new Date(Date.now() + cfg.cacheDurationHours * 3600 * 1000).toISOString()
    : null;

  const billingStatus: BillingStatus =
    exec.billingStatus ||
    (exec.lookupMode === "DEMO"
      ? "UNCHARGED"
      : exec.charged === true
        ? "CHARGED"
        : exec.charged === false
          ? "UNCHARGED"
          : "CHARGE_UNKNOWN");
  const isActuallyBillable =
    exec.lookupMode === "LIVE" && (exec.charged === true || (exec.charged === null && exec.success));
  const estimatedCostPaise =
    billingCfg?.providerUnitCostPaise !== null && billingCfg?.providerUnitCostPaise !== undefined
      ? billingCfg.providerUnitCostPaise
      : cfg.estimatedCostPerReq > 0
        ? Math.round(cfg.estimatedCostPerReq * 100)
        : null;
  const customerChargePaise =
    exec.lookupMode === "LIVE" && exec.success && billingCfg ? billingCfg.customerUnitPricePaise : 0;

  // Deduplicated incident alerts for critical provider issues & recovery
  if (exec.lookupMode === "LIVE") {
    if (exec.success) {
      resolveIncident(
        `provider_balance:${cfg.providerName}`,
        `${cfg.providerName === "way2api" ? "Way2API" : "Datayuge"} Service Recovered`,
        "Live operator verification succeeded again after a previous balance incident."
      );
      resolveIncident(
        `provider_auth:${cfg.providerName}`,
        `${cfg.providerName === "way2api" ? "Way2API" : "Datayuge"} Authentication Recovered`,
        "Live API requests are now authenticating successfully."
      );
    } else if (exec.errorCode === "PROVIDER_INSUFFICIENT_BALANCE" || exec.errorCode === "TRIAL_CREDITS_EXHAUSTED") {
      emitIncidentAlert({
        incidentKey: `provider_balance:${cfg.providerName}`,
        category: "PROVIDER_BALANCE",
        severity: "CRITICAL",
        title: "Provider Wallet Balance Exhausted",
        message: exec.adminMessage || exec.errorMessage || "Way2API reported insufficient balance.",
        cooldownMinutes: 60,
      });
    } else if (exec.errorCode === "INVALID_API_KEY" || exec.errorCode === "MISSING_API_KEY" || exec.errorCode === "IP_RESTRICTION") {
      emitIncidentAlert({
        incidentKey: `provider_auth:${cfg.providerName}`,
        category: "API_AUTH",
        severity: "CRITICAL",
        title: "API Credential / IP Error",
        message: exec.adminMessage || exec.errorMessage || "Provider rejected API credentials.",
        cooldownMinutes: 30,
      });
    } else if (exec.errorCode === "API_PERMISSION_DENIED" || exec.errorCode === "API_SUBSCRIPTION_UNAVAILABLE") {
      emitIncidentAlert({
        incidentKey: `provider_perm:${cfg.providerName}:${apiService}`,
        category: "API_PERMISSION",
        severity: "CRITICAL",
        title: "API Access Denied",
        message: exec.adminMessage || exec.errorMessage || "Provider denied endpoint access.",
        cooldownMinutes: 60,
      });
    } else if (exec.errorCode === "REQUEST_TIMEOUT") {
      emitIncidentAlert({
        incidentKey: `provider_reconcile:${cfg.providerName}`,
        category: "RECONCILIATION",
        severity: "WARNING",
        title: "Pending Billing Reconciliation",
        message: `One or more ${cfg.providerName} requests timed out with UNKNOWN billing status. Reconcile in API Control Center before retrying.`,
        cooldownMinutes: 60,
      });
    }
  }

  db.prepare(`
    INSERT INTO verification_requests (
      id, request_ref, agency_id, user_id, job_id, customer_ref, customer_name,
      original_input, normalized_number, country_code, format_valid, lookup_mode,
      provider_name, api_version, force_refresh, status, is_cached, processing_ms, error_reason, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '+91', 1, ?, ?, ?, ?, ?, 0, ?, ?, ?)
  `).run(
    requestId,
    requestRef,
    params.agencyId || null,
    params.userId || null,
    params.jobId || null,
    params.customerRef || null,
    params.customerName || null,
    norm.original,
    norm.normalized,
    exec.lookupMode,
    exec.providerName,
    exec.apiVersion,
    params.forceRefresh ? 1 : 0,
    status,
    exec.durationMs,
    exec.errorMessage,
    ts
  );

  db.prepare(`
    INSERT INTO verification_results (
      id, request_id, agency_id, normalized_number, original_number, raw_operator,
      normalized_operator, telecom_circle, mnp_status, country, format_valid, status,
      lookup_mode, provider_name, api_version, raw_response_json, error_reason,
      is_cached, fresh_until, processing_ms, verified_at, number_type, provider_order_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'India (+91)', 1, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)
  `).run(
    newId("res"),
    requestId,
    params.agencyId || null,
    norm.normalized,
    norm.original,
    exec.rawOperator,
    exec.normalizedOperator,
    exec.telecomCircle,
    exec.mnpStatus,
    status,
    exec.lookupMode,
    exec.providerName,
    exec.apiVersion,
    exec.rawResponse ? JSON.stringify(exec.rawResponse) : null,
    exec.errorMessage,
    freshUntil,
    exec.durationMs,
    ts,
    exec.numberType || "Not Available",
    exec.orderId || null
  );

  db.prepare(`
    INSERT INTO api_usage_logs (
      id, agency_id, user_id, job_id, request_ref, provider_name, api_version,
      lookup_mode, http_status, duration_ms, success, is_cached, is_duplicate_saved,
      billable_estimate, estimated_cost, error_code, error_message,
      internal_error_code, billing_status, provider_charged, provider_order_id, api_service, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    newId("usg"),
    params.agencyId || null,
    params.userId || null,
    params.jobId || null,
    requestRef,
    exec.providerName,
    exec.apiVersion,
    exec.lookupMode,
    exec.httpStatus,
    exec.durationMs,
    exec.success ? 1 : 0,
    deduplicated ? 1 : 0,
    isActuallyBillable ? 1 : 0,
    isActuallyBillable && estimatedCostPaise !== null ? Number((estimatedCostPaise / 100).toFixed(4)) : 0,
    exec.errorCode,
    exec.errorMessage,
    exec.errorCode,
    billingStatus,
    exec.charged === null ? null : exec.charged ? 1 : 0,
    exec.orderId || null,
    apiService,
    ts
  );

  // Append-only API Transaction Ledger entry (never assumes unknown amounts)
  recordLedgerEntry({
    requestId,
    requestRef,
    userId: params.userId,
    agencyId: params.agencyId,
    providerName: exec.providerName,
    apiService,
    lookupMode: exec.lookupMode,
    requestStatus: status,
    internalErrorCode: exec.errorCode,
    providerMessageCode: exec.providerMessageCode || null,
    providerOrderId: exec.orderId || null,
    httpStatus: exec.httpStatus,
    providerCharged: exec.charged,
    actualChargePaise: null, // Provider response does not expose exact currency amount
    estimatedCostPaise: isActuallyBillable ? estimatedCostPaise : 0,
    customerChargePaise,
    currency: billingCfg?.currency || "INR",
    billingStatus,
    userMessage: exec.userMessage || null,
    adminMessage: exec.adminMessage || exec.errorMessage || null,
    durationMs: exec.durationMs,
    isCached: false,
  });

  // Charge separate NumberIQ customer wallet ONLY if enabled & applicable (never mutates provider wallet)
  if (exec.lookupMode === "LIVE" && exec.success && params.agencyId && customerChargePaise > 0) {
    try {
      recordCustomerWalletMovement({
        agencyId: params.agencyId,
        requestId,
        txType: "DEBIT",
        amountPaise: customerChargePaise,
        description: `Operator lookup ${requestRef} (${apiService})`,
        createdById: params.userId,
      });
    } catch (walletErr) {
      console.error("[customer_wallet_debit_error]", walletErr);
    }
  }

  // Optionally save/update contact database record
  if (params.saveToContacts && norm.normalized) {
    const existingContact = db
      .prepare("SELECT id FROM contacts WHERE normalized_number = ? AND (agency_id = ? OR (agency_id IS NULL AND ? IS NULL))")
      .get(norm.normalized, params.agencyId || null, params.agencyId || null) as
      | { id: string }
      | undefined;

    if (existingContact) {
      db.prepare(`
        UPDATE contacts
        SET current_operator = ?, raw_operator = ?, telecom_circle = ?, mnp_status = ?,
            format_valid = 1, last_verification_status = ?, last_verified_at = ?, last_provider = ?, updated_at = ?
        WHERE id = ?
      `).run(
        exec.normalizedOperator,
        exec.rawOperator,
        exec.telecomCircle,
        exec.mnpStatus,
        status,
        ts,
        exec.providerName,
        ts,
        existingContact.id
      );
    } else {
      db.prepare(`
        INSERT INTO contacts (
          id, agency_id, created_by_id, customer_ref, full_name, original_number, normalized_number,
          country_code, current_operator, raw_operator, telecom_circle, mnp_status, format_valid,
          last_verification_status, last_verified_at, last_provider, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, '+91', ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)
      `).run(
        newId("cnt"),
        params.agencyId || null,
        params.userId || null,
        params.customerRef || null,
        params.customerName || null,
        norm.original,
        norm.normalized,
        exec.normalizedOperator,
        exec.rawOperator,
        exec.telecomCircle,
        exec.mnpStatus,
        status,
        ts,
        exec.providerName,
        ts,
        ts
      );
    }
  }

  return {
    requestId,
    requestRef,
    originalNumber: norm.original,
    normalizedNumber: norm.normalized,
    country: "India (+91)",
    formatValid: true,
    validationError: null,
    status,
    rawOperator: exec.rawOperator,
    normalizedOperator: exec.normalizedOperator,
    telecomCircle: exec.telecomCircle,
    numberType: exec.numberType || "Not Available",
    mnpStatus: exec.mnpStatus,
    providerOrderId: exec.orderId || null,
    providerName: exec.providerName,
    apiVersion: exec.apiVersion,
    lookupMode: exec.lookupMode,
    isCached: false,
    processingMs: exec.durationMs,
    verifiedAt: ts,
    errorCode: exec.errorCode,
    errorMessage: exec.errorMessage,
    userMessage: exec.userMessage || null,
    adminMessage: exec.adminMessage || exec.errorMessage || null,
    billingStatus,
    providerCharged: exec.charged,
    requiresReconciliation: Boolean(exec.requiresReconciliation),
    deduplicated,
    rawResponse: params.includeRawResponse ? exec.rawResponse : null,
    previousVerification,
  };
}
