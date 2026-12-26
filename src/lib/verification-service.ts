import { getDb, newId, nowIso } from "./db";
import { decryptSecret, generateRefCode } from "./crypto";
import { normalizeIndianMobile } from "./phone";
import {
  executeOperatorLookup,
  type DatayugeVersion,
  type ProviderConfigRuntime,
} from "./datayuge";
import { executeWay2ApiLookup } from "./way2api";

export type ActiveProviderId = "datayuge" | "way2api";

export function getActiveProviderName(): ActiveProviderId {
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value_json FROM application_settings WHERE key = 'active_operator_provider'")
      .get() as { value_json: string } | undefined;
    if (row?.value_json) {
      const parsed = JSON.parse(row.value_json);
      if (parsed === "way2api") return "way2api";
    }
  } catch {
    // Fallback to default provider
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
  // Always fall back to environment variables if DB key is missing or undecryptable after restart/key rotation
  if (!apiKey) {
    if (providerName === "datayuge" && process.env.DATAYUGE_API_KEY?.trim()) {
      apiKey = process.env.DATAYUGE_API_KEY.trim();
    } else if (providerName === "way2api" && process.env.WAY2API_API_KEY?.trim()) {
      apiKey = process.env.WAY2API_API_KEY.trim();
    }
  }

  return {
    providerName: row.provider_name,
    apiVersion: row.api_version === "V1" ? "V1" : "V4",
    baseUrl:
      row.base_url ||
      (providerName === "way2api" ? "https://app.way2api.com" : "https://api.datayuge.com"),
    apiPath:
      row.api_path ||
      (providerName === "way2api"
        ? "/api/v1/operator-circle/check"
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
  if (cfg.demoMode) {
    return cfg.providerName === "way2api" ? "Demo · Way2API" : "Demo Mode";
  }
  if (!cfg.isEnabled || !cfg.apiKey) {
    return "Not Configured";
  }
  if (cfg.providerName === "way2api") {
    return "Way2API · Live";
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

  // Execute strictly the single active provider (never both, never failover)
  const exec =
    cfg.providerName === "way2api"
      ? await executeWay2ApiLookup(norm.normalized, {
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
      : {
          ...(await executeOperatorLookup(norm.normalized, cfg)),
          numberType: "Not Available",
          orderId: null as string | null,
          charged: null as boolean | null,
        };
  const status: "SUCCESS" | "FAILED" = exec.success ? "SUCCESS" : "FAILED";
  const freshUntil = exec.success
    ? new Date(Date.now() + cfg.cacheDurationHours * 3600 * 1000).toISOString()
    : null;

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
      billable_estimate, estimated_cost, error_code, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)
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
    exec.lookupMode === "LIVE" ? 1 : 0,
    exec.lookupMode === "LIVE" ? cfg.estimatedCostPerReq : 0,
    exec.errorCode,
    exec.errorMessage,
    ts
  );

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
    rawResponse: params.includeRawResponse ? exec.rawResponse : null,
    previousVerification,
  };
}
