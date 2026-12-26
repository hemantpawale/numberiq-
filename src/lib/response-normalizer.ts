/**
 * Centralized API Response Normalization Service
 *
 * Normalizes provider responses (Way2API, Datayuge) into a strict internal contract
 * including billing status, error classification, sanitized diagnostics, and safe
 * retry eligibility. Never crashes on malformed JSON, HTML, null, or missing fields.
 */

import { classifyProviderError, type ClassifiedError, type InternalErrorCode } from "./error-classifier";
import { normalizeOperatorName } from "./phone";

export type BillingStatus =
  | "PENDING"
  | "UNCHARGED"
  | "CHARGED"
  | "CHARGE_UNKNOWN"
  | "RECONCILED"
  | "REFUNDED"
  | "FAILED";

export interface NormalizedApiResult {
  requestId: string;
  providerName: string;
  apiEndpoint: string;
  httpStatus: number | null;
  providerMessageCode: string | null;
  internalErrorCode: InternalErrorCode | null;
  success: boolean;
  businessStatus: "SUCCESS" | "FAILED" | "NO_RECORD" | "INVALID_INPUT";
  userMessage: string | null;
  adminMessage: string | null;
  recommendedAction: string | null;
  billingStatus: BillingStatus;
  providerCharged: boolean | null;
  actualChargePaise: number | null;
  currency: string;
  retryEligible: boolean;
  requiresReconciliation: boolean;
  providerOrderId: string | null;
  rawOperator: string | null;
  normalizedOperator: string;
  telecomCircle: string;
  numberType: string;
  mnpStatus: string;
  responseTimeMs: number;
  timestamp: string;
  sanitizedPayload: Record<string, unknown> | null;
  classification: ClassifiedError | null;
}

const SENSITIVE_KEYS = new Set([
  "api_key",
  "apikey",
  "authorization",
  "token",
  "secret",
  "password",
  "bearer",
  "access_token",
]);

export function sanitizeProviderPayload(
  payload: unknown,
  depth = 0
): Record<string, unknown> | null {
  if (!payload || typeof payload !== "object" || depth > 4) return null;
  if (Array.isArray(payload)) return { items: payload.slice(0, 10) };

  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
    if (SENSITIVE_KEYS.has(k.toLowerCase())) {
      out[k] = "[REDACTED]";
      continue;
    }
    if (v === null || v === undefined || typeof v === "boolean" || typeof v === "number") {
      out[k] = v ?? null;
    } else if (typeof v === "string") {
      out[k] = v.replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/gi, "Bearer [REDACTED]").slice(0, 500);
    } else if (typeof v === "object") {
      out[k] = sanitizeProviderPayload(v, depth + 1);
    }
  }
  return out;
}

export function deriveBillingStatus(params: {
  lookupMode: "DEMO" | "LIVE";
  success: boolean;
  charged: boolean | null;
  isTimeout?: boolean;
  httpStatus?: number | null;
}): BillingStatus {
  if (params.lookupMode === "DEMO") return "UNCHARGED";
  if (params.charged === true) return "CHARGED";
  if (params.charged === false) return "UNCHARGED";
  if (params.isTimeout) return "CHARGE_UNKNOWN";
  if (params.httpStatus !== null && params.httpStatus !== undefined && params.httpStatus >= 400 && params.httpStatus < 500) {
    return "UNCHARGED";
  }
  if (params.success) return "CHARGE_UNKNOWN";
  return "CHARGE_UNKNOWN";
}

export function normalizeWay2ApiResult(params: {
  requestId: string;
  apiEndpoint: string;
  httpStatus: number | null;
  rawText: string | null;
  responseTimeMs: number;
  lookupMode: "DEMO" | "LIVE";
  isTimeout?: boolean;
  isNetworkError?: boolean;
  networkErrorMessage?: string | null;
}): NormalizedApiResult {
  const timestamp = new Date().toISOString();

  // Timeout or network error before JSON payload exists
  if (params.isTimeout || params.isNetworkError) {
    const classified = classifyProviderError({
      providerName: "way2api",
      httpStatus: params.httpStatus,
      providerMessage: params.networkErrorMessage,
      isTimeout: params.isTimeout,
      isNetworkError: params.isNetworkError,
      providerCharged: null,
    });
    return {
      requestId: params.requestId,
      providerName: "way2api",
      apiEndpoint: params.apiEndpoint,
      httpStatus: params.httpStatus,
      providerMessageCode: null,
      internalErrorCode: classified.code,
      success: false,
      businessStatus: "FAILED",
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      recommendedAction: classified.recommendedAction,
      billingStatus: deriveBillingStatus({
        lookupMode: params.lookupMode,
        success: false,
        charged: null,
        isTimeout: params.isTimeout,
        httpStatus: params.httpStatus,
      }),
      providerCharged: null,
      actualChargePaise: null,
      currency: "INR",
      retryEligible: classified.retryEligible,
      requiresReconciliation: classified.requiresReconciliation,
      providerOrderId: null,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      responseTimeMs: params.responseTimeMs,
      timestamp,
      sanitizedPayload: null,
      classification: classified,
    };
  }

  // Parse JSON safely (handles HTML error pages, empty bodies, truncated JSON)
  let parsed: unknown = null;
  let isNonJson = false;
  if (!params.rawText || !params.rawText.trim()) {
    isNonJson = true;
  } else {
    try {
      parsed = JSON.parse(params.rawText);
    } catch {
      isNonJson = true;
    }
  }

  if (isNonJson || !parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    const snippet = (params.rawText || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 180);
    const classified = classifyProviderError({
      providerName: "way2api",
      httpStatus: params.httpStatus,
      providerMessage: snippet || "Empty or non-JSON body",
      isNonJson: true,
      providerCharged: null,
    });
    return {
      requestId: params.requestId,
      providerName: "way2api",
      apiEndpoint: params.apiEndpoint,
      httpStatus: params.httpStatus,
      providerMessageCode: null,
      internalErrorCode: classified.code,
      success: false,
      businessStatus: "FAILED",
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      recommendedAction: classified.recommendedAction,
      billingStatus: deriveBillingStatus({
        lookupMode: params.lookupMode,
        success: false,
        charged: null,
        httpStatus: params.httpStatus,
      }),
      providerCharged: null,
      actualChargePaise: null,
      currency: "INR",
      retryEligible: classified.retryEligible,
      requiresReconciliation: classified.requiresReconciliation,
      providerOrderId: null,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      responseTimeMs: params.responseTimeMs,
      timestamp,
      sanitizedPayload: null,
      classification: classified,
    };
  }

  const obj = parsed as Record<string, unknown>;
  const charged = typeof obj.charged === "boolean" ? obj.charged : null;
  const orderId =
    typeof obj.order_id === "string" && obj.order_id.trim() ? obj.order_id.trim() : null;
  const messageCode =
    typeof obj.message_code === "string" && obj.message_code.trim()
      ? obj.message_code.trim().toUpperCase()
      : null;
  const providerMessage =
    typeof obj.message === "string" && obj.message.trim()
      ? obj.message.trim()
      : typeof obj.error === "string" && obj.error.trim()
        ? obj.error.trim()
        : null;
  const statusStr = typeof obj.status === "string" ? obj.status.toUpperCase() : "";
  const sanitized = sanitizeProviderPayload(obj);

  // Explicit HTTP error or provider error envelope
  const isFailure =
    (params.httpStatus !== null && params.httpStatus >= 400) ||
    obj.success === false ||
    (statusStr !== "" && statusStr !== "SUCCESS");

  if (isFailure) {
    const classified = classifyProviderError({
      providerName: "way2api",
      httpStatus: params.httpStatus,
      providerMessageCode: messageCode,
      providerMessage,
      providerCharged: charged,
    });
    const businessStatus =
      classified.code === "INVALID_MOBILE_NUMBER"
        ? "INVALID_INPUT"
        : classified.code === "NO_RECORD_FOUND"
          ? "NO_RECORD"
          : "FAILED";

    return {
      requestId: params.requestId,
      providerName: "way2api",
      apiEndpoint: params.apiEndpoint,
      httpStatus: params.httpStatus,
      providerMessageCode: messageCode,
      internalErrorCode: classified.code,
      success: false,
      businessStatus,
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      recommendedAction: classified.recommendedAction,
      billingStatus: deriveBillingStatus({
        lookupMode: params.lookupMode,
        success: false,
        charged,
        httpStatus: params.httpStatus,
      }),
      providerCharged: charged,
      actualChargePaise: null,
      currency: "INR",
      retryEligible: classified.retryEligible,
      requiresReconciliation: classified.requiresReconciliation,
      providerOrderId: orderId,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      responseTimeMs: params.responseTimeMs,
      timestamp,
      sanitizedPayload: sanitized,
      classification: classified,
    };
  }

  // Success path: extract operator / circle / type strictly
  const data = obj.data && typeof obj.data === "object" ? (obj.data as Record<string, unknown>) : null;
  const result =
    data?.result && typeof data.result === "object"
      ? (data.result as Record<string, unknown>)
      : data;

  const rawOperator =
    result && typeof result.operator === "string" && result.operator.trim()
      ? result.operator.trim()
      : null;

  if (!rawOperator) {
    const classified = classifyProviderError({
      providerName: "way2api",
      httpStatus: params.httpStatus,
      providerMessageCode: messageCode || "UNEXPECTED_RESPONSE",
      providerMessage: "Way2API success response did not include operator field",
      isNonJson: true,
      providerCharged: charged,
    });
    return {
      requestId: params.requestId,
      providerName: "way2api",
      apiEndpoint: params.apiEndpoint,
      httpStatus: params.httpStatus,
      providerMessageCode: messageCode,
      internalErrorCode: classified.code,
      success: false,
      businessStatus: "FAILED",
      userMessage: classified.userMessage,
      adminMessage: classified.adminMessage,
      recommendedAction: classified.recommendedAction,
      billingStatus: deriveBillingStatus({
        lookupMode: params.lookupMode,
        success: false,
        charged,
        httpStatus: params.httpStatus,
      }),
      providerCharged: charged,
      actualChargePaise: null,
      currency: "INR",
      retryEligible: false,
      requiresReconciliation: charged !== false,
      providerOrderId: orderId,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      numberType: "Not Available",
      mnpStatus: "Not Available",
      responseTimeMs: params.responseTimeMs,
      timestamp,
      sanitizedPayload: sanitized,
      classification: classified,
    };
  }

  const circle =
    result && typeof result.circle === "string" && result.circle.trim()
      ? result.circle.trim()
      : "Not Available";
  const numberType =
    result && typeof result.type === "string" && result.type.trim()
      ? result.type.trim()
      : "Not Available";

  return {
    requestId: params.requestId,
    providerName: "way2api",
    apiEndpoint: params.apiEndpoint,
    httpStatus: params.httpStatus,
    providerMessageCode: messageCode || "OK",
    internalErrorCode: null,
    success: true,
    businessStatus: "SUCCESS",
    userMessage: null,
    adminMessage: null,
    recommendedAction: null,
    billingStatus: deriveBillingStatus({
      lookupMode: params.lookupMode,
      success: true,
      charged,
      httpStatus: params.httpStatus,
    }),
    providerCharged: charged,
    actualChargePaise: null, // Way2API response does not disclose the currency amount
    currency: "INR",
    retryEligible: false,
    requiresReconciliation: charged === null,
    providerOrderId: orderId,
    rawOperator,
    normalizedOperator: normalizeOperatorName(rawOperator),
    telecomCircle: circle,
    numberType,
    mnpStatus: "Not Available",
    responseTimeMs: params.responseTimeMs,
    timestamp,
    sanitizedPayload: sanitized,
    classification: null,
  };
}
