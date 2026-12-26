import { normalizeOperatorName } from "./phone";
import { normalizeWay2ApiResult, type BillingStatus } from "./response-normalizer";
import {
  getProviderCircuitStatus,
  parseRetryAfterMs,
  recordProviderFailure,
  recordProviderSuccess,
} from "./resilience";

export interface Way2ApiConfigRuntime {
  providerName: "way2api";
  baseUrl: string;
  apiPath: string;
  apiKey: string | null;
  httpMethod: string;
  timeoutMs: number;
  maxConcurrency: number;
  rateLimitPerMinute: number;
  retryLimit: number;
  demoMode: boolean;
  isEnabled: boolean;
}

export interface Way2ApiExecutionResult {
  success: boolean;
  lookupMode: "DEMO" | "LIVE";
  providerName: string;
  apiVersion: "V1";
  rawOperator: string | null;
  normalizedOperator: string;
  telecomCircle: string;
  numberType: string;
  mnpStatus: string;
  charged: boolean | null;
  orderId: string | null;
  httpStatus: number | null;
  durationMs: number;
  rawResponse: Record<string, unknown> | null;
  errorCode: string | null;
  providerMessageCode?: string | null;
  errorMessage: string | null;
  userMessage?: string | null;
  adminMessage?: string | null;
  billingStatus?: BillingStatus;
  requiresReconciliation?: boolean;
  retryAfterMs?: number | null;
  isRetryable: boolean;
}

const APPROVED_WAY2API_HOSTS = new Set(["app.way2api.com", "way2api.com", "www.way2api.com"]);

export function validateWay2ApiBaseUrl(baseUrl: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "https:") {
      return { valid: false, error: "Way2API endpoint must use HTTPS protocol" };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!APPROVED_WAY2API_HOSTS.has(hostname) && !hostname.endsWith(".way2api.com")) {
      return {
        valid: false,
        error: `Host "${hostname}" is not in the approved Way2API host allowlist`,
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: "Invalid Way2API base URL format" };
  }
}

/**
 * Parses official Way2API Operator & Circle response:
 * {
 *   "status": "SUCCESS",
 *   "status_code": 200,
 *   "charged": true,
 *   "success": true,
 *   "message_code": "OK",
 *   "order_id": "W2A...",
 *   "data": { "result": { "mobile_number": "...", "operator": "Jio", "circle": "Karnataka", "type": "Prepaid" } }
 * }
 */
export function parseWay2ApiResponse(payload: unknown): {
  ok: boolean;
  rawOperator: string | null;
  telecomCircle: string;
  numberType: string;
  charged: boolean | null;
  orderId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
} {
  if (!payload || typeof payload !== "object") {
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      numberType: "Not Available",
      charged: null,
      orderId: null,
      errorCode: "UNEXPECTED_RESPONSE",
      errorMessage: "Way2API returned an empty or non-object response",
    };
  }

  const obj = payload as Record<string, unknown>;
  const charged = typeof obj.charged === "boolean" ? obj.charged : null;
  const orderId = typeof obj.order_id === "string" && obj.order_id.trim() ? obj.order_id.trim() : null;
  const statusStr = typeof obj.status === "string" ? obj.status.toUpperCase() : "";

  if (obj.success === false || (statusStr && statusStr !== "SUCCESS")) {
    const msgCode = typeof obj.message_code === "string" ? obj.message_code : null;
    const msg =
      typeof obj.message === "string" && obj.message.trim()
        ? obj.message.trim()
        : typeof obj.error === "string" && obj.error.trim()
          ? obj.error.trim()
          : msgCode || "Way2API lookup failed";
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      numberType: "Not Available",
      charged,
      orderId,
      errorCode: msgCode || "WAY2API_ERROR",
      errorMessage: msg,
    };
  }

  const data = obj.data && typeof obj.data === "object" ? (obj.data as Record<string, unknown>) : null;
  const result =
    data?.result && typeof data.result === "object"
      ? (data.result as Record<string, unknown>)
      : data;

  const op =
    result && typeof result.operator === "string" && result.operator.trim()
      ? result.operator.trim()
      : null;

  if (!op) {
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      numberType: "Not Available",
      charged,
      orderId,
      errorCode: "UNEXPECTED_RESPONSE",
      errorMessage: "Way2API response did not contain operator information",
    };
  }

  const circle =
    result && typeof result.circle === "string" && result.circle.trim()
      ? result.circle.trim()
      : "Not Available";
  const numType =
    result && typeof result.type === "string" && result.type.trim()
      ? result.type.trim()
      : "Not Available";

  return {
    ok: true,
    rawOperator: op,
    telecomCircle: circle,
    numberType: numType,
    charged,
    orderId,
    errorCode: null,
    errorMessage: null,
  };
}

export function runDemoWay2ApiLookup(normalizedNumber: string): Way2ApiExecutionResult {
  const start = Date.now();
  const prefix2 = parseInt(normalizedNumber.slice(0, 2), 10);
  const lastDigit = parseInt(normalizedNumber.slice(9, 10), 10);

  const operators = ["Jio", "Airtel", "Vi", "BSNL", "MTNL"];
  const circles = [
    "Karnataka",
    "Maharashtra & Goa",
    "Delhi NCR",
    "Mumbai",
    "Tamil Nadu",
    "Gujarat",
    "Uttar Pradesh East",
    "West Bengal",
  ];

  const rawOperator = operators[(prefix2 + lastDigit) % operators.length];
  const circle = circles[(prefix2 + lastDigit) % circles.length];
  const numberType = lastDigit % 4 === 0 ? "Postpaid" : "Prepaid";
  const orderId = `W2A_DEMO_${normalizedNumber.slice(-4)}_${Date.now().toString(36).toUpperCase()}`;

  const rawResponse = {
    status: "SUCCESS",
    status_code: 200,
    charged: false,
    success: true,
    message_code: "OK",
    order_id: orderId,
    data: {
      result: {
        mobile_number: normalizedNumber,
        operator: rawOperator,
        circle,
        type: numberType,
      },
    },
    _demo: true,
    _note: "Simulated Way2API Demo Mode response — configure Way2API Bearer token for live lookup",
  };

  return {
    success: true,
    lookupMode: "DEMO",
    providerName: "way2api-demo",
    apiVersion: "V1",
    rawOperator,
    normalizedOperator: normalizeOperatorName(rawOperator),
    telecomCircle: circle,
    numberType,
    mnpStatus: "Not Available",
    charged: false,
    orderId,
    httpStatus: 200,
    durationMs: Math.max(15, Date.now() - start + 30 + lastDigit * 6),
    rawResponse,
    errorCode: null,
    errorMessage: null,
    isRetryable: false,
  };
}

export async function executeWay2ApiLookup(
  normalizedNumber: string,
  config: Way2ApiConfigRuntime
): Promise<Way2ApiExecutionResult> {
  if (config.demoMode || !config.isEnabled) {
    return runDemoWay2ApiLookup(normalizedNumber);
  }

  const start = Date.now();
  const cleanPath = (config.apiPath || "/api/v1/operator-circle/check").startsWith("/")
    ? config.apiPath || "/api/v1/operator-circle/check"
    : `/${config.apiPath}`;

  if (!config.apiKey || !config.apiKey.trim()) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "way2api",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      charged: false,
      orderId: null,
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "MISSING_API_KEY",
      providerMessageCode: "MISSING_API_KEY",
      errorMessage: "Way2API Bearer API key is not configured. Please update API Configuration.",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: "Way2API API key is missing (code: MISSING_API_KEY).",
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: null,
      isRetryable: false,
    };
  }

  const hostCheck = validateWay2ApiBaseUrl(config.baseUrl);
  if (!hostCheck.valid) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "way2api",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      charged: false,
      orderId: null,
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "INVALID_ENDPOINT_HOST",
      providerMessageCode: "INVALID_ENDPOINT_HOST",
      errorMessage: hostCheck.error || "Invalid Way2API base URL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: hostCheck.error || "Invalid Way2API base URL (SSRF check failed).",
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: null,
      isRetryable: false,
    };
  }

  // Check per-provider circuit breaker (prevents hammering during prolonged Way2API outage)
  const circuit = getProviderCircuitStatus("way2api");
  if (circuit.isOpen) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "way2api",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      charged: false,
      orderId: null,
      httpStatus: 503,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "PROVIDER_UNAVAILABLE",
      providerMessageCode: "CIRCUIT_OPEN",
      errorMessage: `Way2API circuit breaker is open after ${circuit.consecutiveFailures} consecutive outages. Retrying in ${Math.ceil(circuit.retryAfterMs / 1000)}s.`,
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `Way2API circuit breaker open (${circuit.consecutiveFailures} failures, last: ${circuit.lastErrorCode || "unknown"}). Retry after ${Math.ceil(circuit.retryAfterMs / 1000)}s.`,
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: circuit.retryAfterMs,
      isRetryable: false,
    };
  }

  const cleanBase = config.baseUrl.replace(/\/+$/, "");
  const url = `${cleanBase}${cleanPath}`;

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(Math.max(config.timeoutMs || 30000, 3000), 60000)
  );

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "NumberIQ/1.0",
      },
      body: JSON.stringify({ mobile_number: normalizedNumber }),
      signal: controller.signal,
      cache: "no-store",
    });

    const durationMs = Date.now() - start;
    const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
    const rawText = await response.text();

    const normalized = normalizeWay2ApiResult({
      requestId: `w2a_${Date.now().toString(36)}`,
      apiEndpoint: cleanPath,
      httpStatus: response.status,
      rawText,
      responseTimeMs: durationMs,
      lookupMode: "LIVE",
    });

    if (normalized.success) {
      recordProviderSuccess("way2api");
      return {
        success: true,
        lookupMode: "LIVE",
        providerName: "way2api",
        apiVersion: "V1",
        rawOperator: normalized.rawOperator,
        normalizedOperator: normalized.normalizedOperator,
        telecomCircle: normalized.telecomCircle,
        numberType: normalized.numberType,
        mnpStatus: normalized.mnpStatus,
        charged: normalized.providerCharged,
        orderId: normalized.providerOrderId,
        httpStatus: normalized.httpStatus,
        durationMs: normalized.responseTimeMs,
        rawResponse: normalized.sanitizedPayload,
        errorCode: null,
        providerMessageCode: normalized.providerMessageCode,
        errorMessage: null,
        userMessage: null,
        adminMessage: null,
        billingStatus: normalized.billingStatus,
        requiresReconciliation: normalized.requiresReconciliation,
        retryAfterMs: null,
        isRetryable: false,
      };
    }

    if (normalized.classification?.tripsCircuitBreaker) {
      recordProviderFailure("way2api", normalized.internalErrorCode);
    }

    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "way2api",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      charged: normalized.providerCharged,
      orderId: normalized.providerOrderId,
      httpStatus: normalized.httpStatus,
      durationMs: normalized.responseTimeMs,
      rawResponse: normalized.sanitizedPayload,
      errorCode: normalized.internalErrorCode || "UNKNOWN_PROVIDER_ERROR",
      providerMessageCode: normalized.providerMessageCode,
      errorMessage: normalized.adminMessage || normalized.userMessage || "Way2API lookup failed",
      userMessage: normalized.userMessage,
      adminMessage: normalized.adminMessage,
      billingStatus: normalized.billingStatus,
      requiresReconciliation: normalized.requiresReconciliation,
      retryAfterMs,
      isRetryable: normalized.retryEligible,
    };
  } catch (err) {
    const durationMs = Date.now() - start;
    const isAbort = err instanceof Error && err.name === "AbortError";

    const normalized = normalizeWay2ApiResult({
      requestId: `w2a_${Date.now().toString(36)}`,
      apiEndpoint: cleanPath,
      httpStatus: null,
      rawText: null,
      responseTimeMs: durationMs,
      lookupMode: "LIVE",
      isTimeout: isAbort,
      isNetworkError: !isAbort,
      networkErrorMessage: isAbort
        ? `Timed out after ${config.timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : "Network error contacting Way2API",
    });

    recordProviderFailure("way2api", normalized.internalErrorCode);

    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "way2api",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      charged: null,
      orderId: null,
      httpStatus: null,
      durationMs,
      rawResponse: null,
      errorCode: normalized.internalErrorCode,
      providerMessageCode: null,
      errorMessage: normalized.adminMessage || normalized.userMessage,
      userMessage: normalized.userMessage,
      adminMessage: normalized.adminMessage,
      billingStatus: normalized.billingStatus,
      requiresReconciliation: normalized.requiresReconciliation,
      retryAfterMs: null,
      isRetryable: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}
