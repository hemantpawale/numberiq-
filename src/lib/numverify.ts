/**
 * Independent Numverify API Adapter
 *
 * Supports BOTH account types:
 *  - Direct Numverify / apilayer.net:
 *      GET https://apilayer.net/api/validate?access_key=KEY&number=919876543210&country_code=IN&format=1
 *  - APILayer Marketplace:
 *      GET https://api.apilayer.com/number_verification/validate?number=919876543210&country_code=IN
 *      Header: apikey: KEY
 *
 * NEVER falls back to Way2API and NEVER emits Way2API error messages.
 * NEVER exposes access_key/apikey in logs or sanitized responses.
 */

import { normalizeOperatorName } from "./phone";
import { sanitizeProviderPayload, type BillingStatus } from "./response-normalizer";
import {
  getProviderCircuitStatus,
  parseRetryAfterMs,
  recordProviderFailure,
  recordProviderSuccess,
} from "./resilience";

export interface NumverifyConfigRuntime {
  providerName: "numverify";
  baseUrl: string;
  apiPath: string;
  apiKey: string | null;
  accountType?: "DIRECT" | "APILAYER_MARKETPLACE";
  countryCode?: string;
  timeoutMs: number;
  maxConcurrency: number;
  rateLimitPerMinute: number;
  retryLimit: number;
  demoMode: boolean;
  isEnabled: boolean;
}

export interface NumverifyExecutionResult {
  success: boolean;
  lookupMode: "DEMO" | "LIVE";
  providerName: "numverify" | "numverify-demo";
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
  providerMessageCode: string | null;
  errorMessage: string | null;
  userMessage: string | null;
  adminMessage: string | null;
  billingStatus: BillingStatus;
  requiresReconciliation: boolean;
  retryAfterMs: number | null;
  isRetryable: boolean;
  // Documented Numverify fields
  numverifyFields?: {
    valid: boolean | null;
    number: string | null;
    localFormat: string | null;
    internationalFormat: string | null;
    countryPrefix: string | null;
    countryCode: string | null;
    countryName: string | null;
    location: string | null;
    carrier: string | null;
    lineType: string | null;
  };
}

const APPROVED_NUMVERIFY_HOSTS = new Set([
  "apilayer.net",
  "www.apilayer.net",
  "api.apilayer.com",
  "numverify.com",
]);

export function validateNumverifyBaseUrl(baseUrl: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "https:") {
      return { valid: false, error: "Numverify endpoint must use HTTPS protocol" };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!APPROVED_NUMVERIFY_HOSTS.has(hostname) && !hostname.endsWith(".apilayer.com") && !hostname.endsWith(".apilayer.net")) {
      return {
        valid: false,
        error: `Host "${hostname}" is not in the approved Numverify/APILayer host allowlist`,
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: "Invalid Numverify base URL format" };
  }
}

function scrubNumverifySecrets(text: string): string {
  return text
    .replace(/access_key=[^&\s"']+/gi, "access_key=[REDACTED]")
    .replace(/apikey=[^&\s"']+/gi, "apikey=[REDACTED]")
    .replace(/\b[a-f0-9]{32,64}\b/gi, "[REDACTED_KEY]")
    .slice(0, 260);
}

/**
 * Maps official Numverify JSON error codes returned even on HTTP 200:
 *  - 101: invalid_access_key
 *  - 102: inactive_user
 *  - 103: invalid_api_function
 *  - 104: usage_limit_reached
 *  - 105: https_access_restricted (Free plan supports HTTP only on legacy direct accounts)
 *  - 106: rate_limit_reached
 *  - 210: no_phone_number_provided
 *  - 310: invalid_country_code
 */
export function mapNumverifyError(
  errorObj: Record<string, unknown> | null,
  httpStatus: number | null
): {
  internalCode: string;
  providerCode: string;
  userMessage: string;
  adminMessage: string;
  isRetryable: boolean;
  tripsCircuitBreaker: boolean;
} {
  const code = errorObj?.code !== undefined ? Number(errorObj.code) : NaN;
  const type = typeof errorObj?.type === "string" ? errorObj.type.toUpperCase() : "";
  const info = scrubNumverifySecrets(
    typeof errorObj?.info === "string"
      ? errorObj.info
      : typeof errorObj?.message === "string"
        ? errorObj.message
        : ""
  );

  if (code === 101 || type === "INVALID_ACCESS_KEY" || httpStatus === 401) {
    return {
      internalCode: "INVALID_API_KEY",
      providerCode: String(errorObj?.type || "invalid_access_key"),
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `Numverify rejected the API key (${code || httpStatus}): ${info || "Invalid Numverify access_key or APILayer apikey"}.`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 102 || type === "INACTIVE_USER" || httpStatus === 403) {
    return {
      internalCode: "API_PERMISSION_DENIED",
      providerCode: String(errorObj?.type || "inactive_user"),
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `Numverify account or subscription denied access (${code || httpStatus}): ${info || "Account inactive or endpoint not subscribed"}.`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 103 || type === "INVALID_API_FUNCTION") {
    return {
      internalCode: "INVALID_ENDPOINT",
      providerCode: "invalid_api_function",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `Numverify invalid endpoint function (103): ${info || "Verify /validate endpoint path"}.`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 104 || type === "USAGE_LIMIT_REACHED") {
    return {
      internalCode: "USAGE_LIMIT_REACHED",
      providerCode: "usage_limit_reached",
      userMessage: "The verification service monthly limit has been reached. Please try again later.",
      adminMessage: `Numverify monthly usage limit reached (104): ${info || "Upgrade plan or wait for quota reset"}.`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 105 || type === "HTTPS_ACCESS_RESTRICTED") {
    return {
      internalCode: "HTTPS_ACCESS_RESTRICTED",
      providerCode: "https_access_restricted",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `Numverify plan restricts HTTPS access (105): ${info || "Direct Numverify free plan requires upgrade or APILayer marketplace endpoint (api.apilayer.com)."}`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 106 || type === "RATE_LIMIT_REACHED" || httpStatus === 429) {
    return {
      internalCode: "RATE_LIMIT_EXCEEDED",
      providerCode: "rate_limit_reached",
      userMessage: "The verification service is busy. Please try again shortly.",
      adminMessage: `Numverify rate limit exceeded (${code || 429}): ${info || "Slow down request rate"}.`,
      isRetryable: true,
      tripsCircuitBreaker: false,
    };
  }
  if (code === 210 || code === 310 || httpStatus === 400) {
    return {
      internalCode: "INVALID_MOBILE_NUMBER",
      providerCode: String(errorObj?.type || `HTTP_${httpStatus || 400}`),
      userMessage: "Please enter a valid mobile number.",
      adminMessage: `Numverify rejected input (${code || httpStatus}): ${info || "Invalid mobile number or country code"}.`,
      isRetryable: false,
      tripsCircuitBreaker: false,
    };
  }
  if (httpStatus !== null && httpStatus >= 500) {
    return {
      internalCode: "PROVIDER_UNAVAILABLE",
      providerCode: `HTTP_${httpStatus}`,
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `Numverify server outage (HTTP ${httpStatus}): ${info || "Upstream error"}.`,
      isRetryable: true,
      tripsCircuitBreaker: true,
    };
  }
  return {
    internalCode: "UNKNOWN_PROVIDER_ERROR",
    providerCode: String(errorObj?.type || (Number.isFinite(code) ? code : "UNKNOWN")),
    userMessage: "The verification service is temporarily experiencing technical difficulties.",
    adminMessage: `Numverify error (HTTP ${httpStatus ?? "N/A"}): ${info || "Unrecognized response"}.`,
    isRetryable: false,
    tripsCircuitBreaker: false,
  };
}

export function runDemoNumverifyLookup(normalizedNumber: string): NumverifyExecutionResult {
  const start = Date.now();
  const carrier = "Reliance Jio Infocomm Ltd.";
  const rawResponse = {
    valid: true,
    number: `91${normalizedNumber}`,
    local_format: `0${normalizedNumber}`,
    international_format: `+91${normalizedNumber}`,
    country_prefix: "+91",
    country_code: "IN",
    country_name: "India (Republic of)",
    location: "India",
    carrier,
    line_type: "mobile",
    _demo: true,
  };

  return {
    success: true,
    lookupMode: "DEMO",
    providerName: "numverify-demo",
    apiVersion: "V1",
    rawOperator: carrier,
    normalizedOperator: normalizeOperatorName(carrier),
    telecomCircle: "Not Provided by This Provider",
    numberType: "mobile",
    mnpStatus: "Not Provided by This Provider",
    charged: false,
    orderId: null,
    httpStatus: 200,
    durationMs: Math.max(12, Date.now() - start + 25),
    rawResponse,
    errorCode: null,
    providerMessageCode: "OK",
    errorMessage: null,
    userMessage: null,
    adminMessage: null,
    billingStatus: "UNCHARGED",
    requiresReconciliation: false,
    retryAfterMs: null,
    isRetryable: false,
    numverifyFields: {
      valid: true,
      number: `91${normalizedNumber}`,
      localFormat: `0${normalizedNumber}`,
      internationalFormat: `+91${normalizedNumber}`,
      countryPrefix: "+91",
      countryCode: "IN",
      countryName: "India (Republic of)",
      location: "India",
      carrier,
      lineType: "mobile",
    },
  };
}

export async function executeNumverifyLookup(
  normalizedNumber: string,
  config: NumverifyConfigRuntime
): Promise<NumverifyExecutionResult> {
  if (config.demoMode || !config.isEnabled) {
    return runDemoNumverifyLookup(normalizedNumber);
  }

  const start = Date.now();

  if (!config.apiKey || !config.apiKey.trim()) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "numverify",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Provided by This Provider",
      numberType: "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: false,
      orderId: null,
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "MISSING_API_KEY",
      providerMessageCode: "MISSING_API_KEY",
      errorMessage: "Numverify API key is not configured (NUMVERIFY_API_KEY).",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: "Numverify API key is missing. Add NUMVERIFY_API_KEY in API Configuration or environment variables.",
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: null,
      isRetryable: false,
    };
  }

  const baseUrl = (config.baseUrl || "https://apilayer.net/api").replace(/\/+$/, "");
  const hostCheck = validateNumverifyBaseUrl(baseUrl);
  if (!hostCheck.valid) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "numverify",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Provided by This Provider",
      numberType: "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: false,
      orderId: null,
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "INVALID_ENDPOINT_HOST",
      providerMessageCode: "INVALID_ENDPOINT_HOST",
      errorMessage: hostCheck.error || "Invalid Numverify base URL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: hostCheck.error || "Invalid Numverify base URL.",
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: null,
      isRetryable: false,
    };
  }

  const circuit = getProviderCircuitStatus("numverify");
  if (circuit.isOpen) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "numverify",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Provided by This Provider",
      numberType: "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: false,
      orderId: null,
      httpStatus: 503,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "PROVIDER_UNAVAILABLE",
      providerMessageCode: "CIRCUIT_OPEN",
      errorMessage: `Numverify circuit breaker is open. Retry in ${Math.ceil(circuit.retryAfterMs / 1000)}s.`,
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `Numverify circuit breaker open after ${circuit.consecutiveFailures} failures.`,
      billingStatus: "UNCHARGED",
      requiresReconciliation: false,
      retryAfterMs: circuit.retryAfterMs,
      isRetryable: false,
    };
  }

  const isMarketplace =
    config.accountType === "APILAYER_MARKETPLACE" ||
    baseUrl.toLowerCase().includes("api.apilayer.com");
  const cleanPath = (
    config.apiPath || (isMarketplace ? "/number_verification/validate" : "/validate")
  ).startsWith("/")
    ? config.apiPath || (isMarketplace ? "/number_verification/validate" : "/validate")
    : `/${config.apiPath}`;

  const countryCode = (config.countryCode || "IN").toUpperCase();
  const urlObj = new URL(`${baseUrl}${cleanPath}`);
  urlObj.searchParams.set("number", normalizedNumber);
  urlObj.searchParams.set("country_code", countryCode);

  const headers: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": "NumberIQ/1.0",
  };

  if (isMarketplace) {
    headers.apikey = config.apiKey.trim();
  } else {
    urlObj.searchParams.set("access_key", config.apiKey.trim());
    urlObj.searchParams.set("format", "1");
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.min(Math.max(config.timeoutMs || 30000, 3000), 60000)
  );

  try {
    const response = await fetch(urlObj.toString(), {
      method: "GET",
      headers,
      signal: controller.signal,
      cache: "no-store",
    });

    const durationMs = Date.now() - start;
    const retryAfterMs = parseRetryAfterMs(response.headers.get("retry-after"));
    const text = await response.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      const mapped = mapNumverifyError({ info: "Non-JSON response from Numverify" }, response.status);
      if (mapped.tripsCircuitBreaker) recordProviderFailure("numverify", mapped.internalCode);
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: "numverify",
        apiVersion: "V1",
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Provided by This Provider",
        numberType: "Not Provided by This Provider",
        mnpStatus: "Not Provided by This Provider",
        charged: null,
        orderId: null,
        httpStatus: response.status,
        durationMs,
        rawResponse: null,
        errorCode: "INVALID_API_RESPONSE",
        providerMessageCode: "NON_JSON",
        errorMessage: mapped.adminMessage,
        userMessage: mapped.userMessage,
        adminMessage: mapped.adminMessage,
        billingStatus: "CHARGE_UNKNOWN",
        requiresReconciliation: true,
        retryAfterMs,
        isRetryable: false,
      };
    }

    const obj = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
    const sanitized = sanitizeProviderPayload(obj);

    // Numverify returns { "success": false, "error": { "code": 101, "type": "...", "info": "..." } } even on HTTP 200!
    if (response.status >= 400 || obj.success === false || (obj.error && typeof obj.error === "object")) {
      const errObj =
        obj.error && typeof obj.error === "object" ? (obj.error as Record<string, unknown>) : obj;
      const mapped = mapNumverifyError(errObj, response.status);
      if (mapped.tripsCircuitBreaker) recordProviderFailure("numverify", mapped.internalCode);
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: "numverify",
        apiVersion: "V1",
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Provided by This Provider",
        numberType: "Not Provided by This Provider",
        mnpStatus: "Not Provided by This Provider",
        charged: false,
        orderId: null,
        httpStatus: response.status,
        durationMs,
        rawResponse: sanitized,
        errorCode: mapped.internalCode,
        providerMessageCode: mapped.providerCode,
        errorMessage: mapped.adminMessage,
        userMessage: mapped.userMessage,
        adminMessage: mapped.adminMessage,
        billingStatus: "UNCHARGED",
        requiresReconciliation: false,
        retryAfterMs,
        isRetryable: mapped.isRetryable,
      };
    }

    const valid = typeof obj.valid === "boolean" ? obj.valid : null;
    const carrier = typeof obj.carrier === "string" && obj.carrier.trim() ? obj.carrier.trim() : null;
    const location = typeof obj.location === "string" && obj.location.trim() ? obj.location.trim() : null;
    const lineType = typeof obj.line_type === "string" && obj.line_type.trim() ? obj.line_type.trim() : null;

    recordProviderSuccess("numverify");

    return {
      success: valid !== false,
      lookupMode: "LIVE",
      providerName: "numverify",
      apiVersion: "V1",
      rawOperator: carrier,
      normalizedOperator: carrier ? normalizeOperatorName(carrier) : "Unknown",
      telecomCircle: location || "Not Provided by This Provider",
      numberType: lineType || "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: null, // Numverify does not include a per-response charged boolean
      orderId: null,
      httpStatus: response.status,
      durationMs,
      rawResponse: sanitized,
      errorCode: valid === false ? "INVALID_MOBILE_NUMBER" : null,
      providerMessageCode: valid === false ? "INVALID_NUMBER" : "OK",
      errorMessage: valid === false ? "Numverify reported this mobile number as invalid." : null,
      userMessage: valid === false ? "Please enter a valid mobile number." : null,
      adminMessage: valid === false ? "Numverify returned valid=false for this number." : null,
      billingStatus: "CHARGE_UNKNOWN",
      requiresReconciliation: false,
      retryAfterMs: null,
      isRetryable: false,
      numverifyFields: {
        valid,
        number: typeof obj.number === "string" ? obj.number : null,
        localFormat: typeof obj.local_format === "string" ? obj.local_format : null,
        internationalFormat:
          typeof obj.international_format === "string" ? obj.international_format : null,
        countryPrefix: typeof obj.country_prefix === "string" ? obj.country_prefix : null,
        countryCode: typeof obj.country_code === "string" ? obj.country_code : null,
        countryName: typeof obj.country_name === "string" ? obj.country_name : null,
        location,
        carrier,
        lineType,
      },
    };
  } catch (err) {
    const durationMs = Date.now() - start;
    const isAbort = err instanceof Error && err.name === "AbortError";
    recordProviderFailure("numverify", isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR");
    const msg = scrubNumverifySecrets(err instanceof Error ? err.message : "Network error");
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: "numverify",
      apiVersion: "V1",
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Provided by This Provider",
      numberType: "Not Provided by This Provider",
      mnpStatus: "Not Provided by This Provider",
      charged: null,
      orderId: null,
      httpStatus: null,
      durationMs,
      rawResponse: null,
      errorCode: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      providerMessageCode: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
      errorMessage: isAbort
        ? `Numverify request timed out after ${config.timeoutMs}ms`
        : `Network error contacting Numverify: ${msg}`,
      userMessage: isAbort
        ? "Your request is being processed. Please check its status before submitting again."
        : "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: isAbort
        ? `Numverify request timed out after ${config.timeoutMs}ms.`
        : `Network error contacting Numverify: ${msg}`,
      billingStatus: isAbort ? "CHARGE_UNKNOWN" : "UNCHARGED",
      requiresReconciliation: isAbort,
      retryAfterMs: null,
      isRetryable: false,
    };
  } finally {
    clearTimeout(timeout);
  }
}
