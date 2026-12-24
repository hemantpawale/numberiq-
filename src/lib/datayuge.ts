import { normalizeOperatorName } from "./phone";

export type DatayugeVersion = "V1" | "V4";
export type LookupMode = "DEMO" | "LIVE";

export interface ProviderConfigRuntime {
  providerName: string;
  apiVersion: DatayugeVersion;
  baseUrl: string;
  apiPath: string | null;
  apiKey: string | null;
  httpMethod: string;
  timeoutMs: number;
  maxConcurrency: number;
  rateLimitPerMinute: number;
  retryLimit: number;
  demoMode: boolean;
  isEnabled: boolean;
}

export interface LookupExecutionResult {
  success: boolean;
  lookupMode: LookupMode;
  providerName: string;
  apiVersion: DatayugeVersion;
  rawOperator: string | null;
  normalizedOperator: string;
  telecomCircle: string;
  mnpStatus: string;
  httpStatus: number | null;
  durationMs: number;
  rawResponse: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  isRetryable: boolean;
}

// Strict SSRF allowlist for Datayuge endpoints
const APPROVED_DATAYUGE_HOSTS = new Set([
  "api.datayuge.com",
  "datayuge.com",
  "www.datayuge.com",
]);

export function validateDatayugeBaseUrl(baseUrl: string): { valid: boolean; error?: string } {
  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== "https:") {
      return { valid: false, error: "Datayuge endpoint must use HTTPS protocol" };
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!APPROVED_DATAYUGE_HOSTS.has(hostname) && !hostname.endsWith(".datayuge.com")) {
      return {
        valid: false,
        error: `Host "${hostname}" is not in the approved Datayuge host allowlist`,
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, error: "Invalid base URL format" };
  }
}

// In-process circuit breaker for Datayuge outages
const circuitState = {
  consecutiveFailures: 0,
  openedAt: 0,
  threshold: 5,
  cooldownMs: 60_000,
};

export function getCircuitBreakerStatus() {
  const isOpen =
    circuitState.consecutiveFailures >= circuitState.threshold &&
    Date.now() - circuitState.openedAt < circuitState.cooldownMs;
  return {
    isOpen,
    consecutiveFailures: circuitState.consecutiveFailures,
    retryAfterMs: isOpen
      ? Math.max(0, circuitState.cooldownMs - (Date.now() - circuitState.openedAt))
      : 0,
  };
}

function recordCircuitSuccess() {
  circuitState.consecutiveFailures = 0;
  circuitState.openedAt = 0;
}

function recordCircuitFailure() {
  circuitState.consecutiveFailures += 1;
  if (circuitState.consecutiveFailures >= circuitState.threshold) {
    circuitState.openedAt = Date.now();
  }
}

/**
 * Parses Datayuge V4 and V1 responses accurately per official docs:
 * V4: { "operator": "Airtel", "circle": "Karnataka" }
 * V1: { "success": true, "data": { "operator": "Airtel", "circle": "Karnataka" } }
 */
export function parseDatayugeResponse(
  payload: unknown,
  version: DatayugeVersion
): {
  ok: boolean;
  rawOperator: string | null;
  telecomCircle: string;
  mnpStatus: string;
  errorCode: string | null;
  errorMessage: string | null;
} {
  if (!payload || typeof payload !== "object") {
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      errorCode: "UNEXPECTED_RESPONSE",
      errorMessage: "Provider returned an empty or non-object response",
    };
  }

  const obj = payload as Record<string, unknown>;

  // Common provider error formats
  if (typeof obj.error === "string" && obj.error.trim().length > 0) {
    const lower = obj.error.toLowerCase();
    const isAuth = lower.includes("invalid api key") || lower.includes("not active");
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      errorCode: isAuth ? "INVALID_API_KEY" : "PROVIDER_ERROR",
      errorMessage: obj.error.trim(),
    };
  }

  if (obj.success === false) {
    const msg =
      typeof obj.message === "string"
        ? obj.message
        : "Provider reported unsuccessful lookup";
    return {
      ok: false,
      rawOperator: null,
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      errorCode: msg.toLowerCase().includes("incorrect")
        ? "INVALID_MOBILE_NUMBER"
        : "PROVIDER_REJECTED",
      errorMessage: msg,
    };
  }

  // V1 wrapped shape: { success: true, data: { operator, circle } }
  if (version === "V1" || (obj.data && typeof obj.data === "object")) {
    const data = (obj.data || {}) as Record<string, unknown>;
    const op = typeof data.operator === "string" ? data.operator.trim() : null;
    const circle =
      typeof data.circle === "string" && data.circle.trim()
        ? data.circle.trim()
        : "Not Available";
    if (op) {
      return {
        ok: true,
        rawOperator: op,
        telecomCircle: circle,
        mnpStatus:
          typeof data.ported === "string"
            ? data.ported
            : typeof data.mnp_status === "string"
              ? data.mnp_status
              : "Not Available",
        errorCode: null,
        errorMessage: null,
      };
    }
  }

  // V4 flat shape: { operator, circle }
  if (typeof obj.operator === "string" && obj.operator.trim().length > 0) {
    return {
      ok: true,
      rawOperator: obj.operator.trim(),
      telecomCircle:
        typeof obj.circle === "string" && obj.circle.trim()
          ? obj.circle.trim()
          : "Not Available",
      mnpStatus:
        typeof obj.ported === "string"
          ? obj.ported
          : typeof obj.mnp_status === "string"
            ? obj.mnp_status
            : "Not Available",
      errorCode: null,
      errorMessage: null,
    };
  }

  return {
    ok: false,
    rawOperator: null,
    telecomCircle: "Not Available",
    mnpStatus: "Not Available",
    errorCode: "UNEXPECTED_RESPONSE",
    errorMessage: "Response did not match expected Datayuge V1/V4 schema",
  };
}

/**
 * Deterministic Demo Mode lookup based on Indian telecom numbering prefixes.
 * Strictly labeled lookupMode: "DEMO" and NEVER presented as live API verification.
 */
export function runDemoOperatorLookup(
  normalizedNumber: string,
  version: DatayugeVersion
): LookupExecutionResult {
  const start = Date.now();
  const prefix2 = parseInt(normalizedNumber.slice(0, 2), 10);
  const lastDigit = parseInt(normalizedNumber.slice(9, 10), 10);

  const rawOperators = [
    "Airtel",
    "Jio",
    version === "V4" ? "Vodafone" : "Vi",
    version === "V4" ? "Idea" : "Vi",
    "BSNL",
    "MTNL",
  ];
  const circles = [
    "Karnataka",
    "Maharashtra & Goa",
    "Delhi NCR",
    "Mumbai",
    "Tamil Nadu",
    "Gujarat",
    "Uttar Pradesh East",
    "West Bengal",
    "Rajasthan",
    "Andhra Pradesh & Telangana",
    "Kerala",
    "Punjab",
  ];

  // Deterministic assignment based on digits so repeat lookups are consistent
  const opIndex =
    prefix2 >= 96
      ? 0
      : prefix2 >= 91
        ? 1
        : prefix2 >= 86
          ? 2
          : prefix2 >= 80
            ? 3
            : prefix2 >= 75
              ? 4
              : (prefix2 + lastDigit) % rawOperators.length;

  const rawOperator = rawOperators[opIndex];
  const circle = circles[(prefix2 + lastDigit) % circles.length];
  const rawResponse =
    version === "V1"
      ? {
          success: true,
          data: { operator: rawOperator, circle },
          _demo: true,
          _note: "Simulated Demo Mode response — configure Datayuge credentials for live lookup",
        }
      : {
          operator: rawOperator,
          circle,
          _demo: true,
          _note: "Simulated Demo Mode response — configure Datayuge credentials for live lookup",
        };

  return {
    success: true,
    lookupMode: "DEMO",
    providerName: "datayuge-demo",
    apiVersion: version,
    rawOperator,
    normalizedOperator: normalizeOperatorName(rawOperator),
    telecomCircle: circle,
    mnpStatus: "Not Available",
    httpStatus: 200,
    durationMs: Math.max(12, Date.now() - start + 35 + (lastDigit * 7)),
    rawResponse,
    errorCode: null,
    errorMessage: null,
    isRetryable: false,
  };
}

/**
 * Executes a single operator lookup via Datayuge (Live Mode) or Demo Mode.
 * Enforces SSRF host validation, timeouts, circuit breaker, and zero credential logging.
 */
export async function executeOperatorLookup(
  normalizedNumber: string,
  config: ProviderConfigRuntime
): Promise<LookupExecutionResult> {
  if (config.demoMode || !config.isEnabled) {
    return runDemoOperatorLookup(normalizedNumber, config.apiVersion);
  }

  const start = Date.now();

  if (!config.apiKey) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "MISSING_API_KEY",
      errorMessage: "Datayuge API key is not configured. Please update API Configuration.",
      isRetryable: false,
    };
  }

  if (!config.apiPath || !config.apiPath.trim()) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "MISSING_API_PATH",
      errorMessage:
        "Account-specific Datayuge endpoint path is not configured. Enter the path supplied by Datayuge after subscription.",
      isRetryable: false,
    };
  }

  const baseValidation = validateDatayugeBaseUrl(config.baseUrl);
  if (!baseValidation.valid) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "INVALID_ENDPOINT_HOST",
      errorMessage: baseValidation.error || "Invalid Datayuge base URL",
      isRetryable: false,
    };
  }

  const cb = getCircuitBreakerStatus();
  if (cb.isOpen) {
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      httpStatus: null,
      durationMs: Date.now() - start,
      rawResponse: null,
      errorCode: "CIRCUIT_OPEN",
      errorMessage: `Provider circuit breaker is open due to repeated failures. Retry in ${Math.ceil(cb.retryAfterMs / 1000)}s.`,
      isRetryable: true,
    };
  }

  const cleanBase = config.baseUrl.replace(/\/+$/, "");
  const cleanPath = config.apiPath.startsWith("/") ? config.apiPath : `/${config.apiPath}`;
  const url = new URL(`${cleanBase}${cleanPath}`);
  url.searchParams.set("number", normalizedNumber);
  url.searchParams.set("apikey", config.apiKey);

  const method = (config.httpMethod || "GET").toUpperCase() === "POST" ? "POST" : "GET";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.min(Math.max(config.timeoutMs || 30000, 3000), 60000));

  try {
    const response = await fetch(url.toString(), {
      method,
      headers: {
        Accept: "application/json",
        "User-Agent": "NumberIQ/1.0",
      },
      signal: controller.signal,
      cache: "no-store",
    });

    const durationMs = Date.now() - start;
    const text = await response.text();
    let json: unknown = null;

    try {
      json = JSON.parse(text);
    } catch {
      recordCircuitFailure();
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: config.providerName,
        apiVersion: config.apiVersion,
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        mnpStatus: "Not Available",
        httpStatus: response.status,
        durationMs,
        rawResponse: null,
        errorCode: "NON_JSON_RESPONSE",
        errorMessage: `Provider returned non-JSON response (HTTP ${response.status})`,
        isRetryable: response.status >= 500,
      };
    }

    if (response.status === 429) {
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: config.providerName,
        apiVersion: config.apiVersion,
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        mnpStatus: "Not Available",
        httpStatus: 429,
        durationMs,
        rawResponse: json as Record<string, unknown>,
        errorCode: "RATE_LIMIT_EXCEEDED",
        errorMessage: "Provider rate limit exceeded. Please wait before retrying.",
        isRetryable: true,
      };
    }

    if (response.status >= 500) {
      recordCircuitFailure();
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: config.providerName,
        apiVersion: config.apiVersion,
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        mnpStatus: "Not Available",
        httpStatus: response.status,
        durationMs,
        rawResponse: json as Record<string, unknown>,
        errorCode: "PROVIDER_OUTAGE",
        errorMessage: `Datayuge service error (HTTP ${response.status})`,
        isRetryable: true,
      };
    }

    const parsed = parseDatayugeResponse(json, config.apiVersion);
    if (!parsed.ok) {
      return {
        success: false,
        lookupMode: "LIVE",
        providerName: config.providerName,
        apiVersion: config.apiVersion,
        rawOperator: null,
        normalizedOperator: "Unknown",
        telecomCircle: "Not Available",
        mnpStatus: "Not Available",
        httpStatus: response.status,
        durationMs,
        rawResponse: json as Record<string, unknown>,
        errorCode: parsed.errorCode,
        errorMessage: parsed.errorMessage,
        isRetryable: false,
      };
    }

    recordCircuitSuccess();
    return {
      success: true,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: parsed.rawOperator,
      normalizedOperator: normalizeOperatorName(parsed.rawOperator),
      telecomCircle: parsed.telecomCircle,
      mnpStatus: parsed.mnpStatus,
      httpStatus: response.status,
      durationMs,
      rawResponse: json as Record<string, unknown>,
      errorCode: null,
      errorMessage: null,
      isRetryable: false,
    };
  } catch (err) {
    const durationMs = Date.now() - start;
    const isAbort = err instanceof Error && err.name === "AbortError";
    recordCircuitFailure();
    return {
      success: false,
      lookupMode: "LIVE",
      providerName: config.providerName,
      apiVersion: config.apiVersion,
      rawOperator: null,
      normalizedOperator: "Unknown",
      telecomCircle: "Not Available",
      mnpStatus: "Not Available",
      httpStatus: null,
      durationMs,
      rawResponse: null,
      errorCode: isAbort ? "REQUEST_TIMEOUT" : "NETWORK_ERROR",
      errorMessage: isAbort
        ? `Datayuge API request timed out after ${config.timeoutMs}ms`
        : err instanceof Error
          ? `Network error contacting Datayuge: ${err.message}`
          : "Network error contacting Datayuge",
      isRetryable: false, // Ambiguous whether request reached provider — do not auto-retry billable requests
    };
  } finally {
    clearTimeout(timeout);
  }
}
