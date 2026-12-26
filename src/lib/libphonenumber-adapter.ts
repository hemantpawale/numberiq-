/**
 * Offline Indian Mobile Validation Adapter (Google libphonenumber-compatible format rules)
 *
 * Performs zero-cost local format validation & normalization without making external HTTP calls.
 * Never fabricates live operator, circle, MNP, or SIM reachability data.
 */

import { normalizeIndianMobile } from "./phone";

export function executeOfflineValidationLookup(rawInput: string) {
  const start = Date.now();
  const norm = normalizeIndianMobile(rawInput);

  if (!norm.isValid || !norm.normalized) {
    return {
      success: false,
      lookupMode: "DEMO" as const,
      providerName: "libphonenumber",
      apiVersion: "V1" as const,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Provided by This Provider",
      numberType: "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: false,
      orderId: null,
      httpStatus: 400,
      durationMs: Math.max(1, Date.now() - start),
      rawResponse: { valid: false, error: norm.error },
      errorCode: "INVALID_MOBILE_NUMBER",
      providerMessageCode: "INVALID_FORMAT",
      errorMessage: norm.error || "Invalid Indian mobile number format.",
      userMessage: "Please enter a valid mobile number.",
      adminMessage: norm.error || "Offline format validation failed.",
      billingStatus: "UNCHARGED" as const,
      requiresReconciliation: false,
      isRetryable: false,
    };
  }

  return {
    success: true,
    lookupMode: "LIVE" as const,
    providerName: "libphonenumber",
    apiVersion: "V1" as const,
    rawOperator: null,
    normalizedOperator: "Not Provided by This Provider",
    telecomCircle: "Not Provided by This Provider",
    numberType: "mobile",
    mnpStatus: "Not Provided by This Provider",
    charged: false,
    orderId: null,
    httpStatus: 200,
    durationMs: Math.max(1, Date.now() - start),
    rawResponse: {
      valid: true,
      country_code: "IN",
      country_prefix: "+91",
      e164: `+91${norm.normalized}`,
      national: norm.normalized,
      line_type: "mobile",
      _note: "Offline format validation only; no external carrier/MNP API contacted.",
    },
    errorCode: null,
    providerMessageCode: "VALID_FORMAT",
    errorMessage: null,
    userMessage: null,
    adminMessage: null,
    billingStatus: "UNCHARGED" as const,
    requiresReconciliation: false,
    isRetryable: false,
  };
}
