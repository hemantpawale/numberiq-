/**
 * Centralized Advanced Error Classification Engine
 *
 * Classifies provider HTTP status codes, documented message codes, and runtime errors
 * into 19 strict internal error codes. NEVER maps unknown or generic failures to
 * INSUFFICIENT_BALANCE. Separates friendly regular-user messages from sanitized admin
 * diagnostics.
 */

export type InternalErrorCode =
  | "INVALID_API_KEY"
  | "MISSING_API_KEY"
  | "IP_RESTRICTION"
  | "PROVIDER_INSUFFICIENT_BALANCE"
  | "CUSTOMER_INSUFFICIENT_CREDITS"
  | "TRIAL_CREDITS_EXHAUSTED"
  | "API_SUBSCRIPTION_UNAVAILABLE"
  | "API_PERMISSION_DENIED"
  | "INVALID_MOBILE_NUMBER"
  | "NO_RECORD_FOUND"
  | "VERIFICATION_FAILED"
  | "RATE_LIMIT_EXCEEDED"
  | "PROVIDER_UNAVAILABLE"
  | "NETWORK_ERROR"
  | "REQUEST_TIMEOUT"
  | "DUPLICATE_REQUEST"
  | "DATABASE_ERROR"
  | "INVALID_API_RESPONSE"
  | "API_SERVICE_PAUSED"
  | "QUOTA_EXCEEDED"
  | "UNKNOWN_PROVIDER_ERROR";

export type ErrorSeverity = "INFO" | "WARNING" | "ERROR" | "CRITICAL";

export interface ClassifiedError {
  code: InternalErrorCode;
  severity: ErrorSeverity;
  userMessage: string;
  adminMessage: string;
  recommendedAction: string;
  retryEligible: boolean;
  tripsCircuitBreaker: boolean;
  requiresReconciliation: boolean;
  isProviderBalanceIssue: boolean;
  isCustomerCreditIssue: boolean;
  isCredentialIssue: boolean;
}

export interface ClassifyErrorInput {
  providerName: string;
  httpStatus?: number | null;
  providerMessageCode?: string | null;
  providerMessage?: string | null;
  isTimeout?: boolean;
  isNetworkError?: boolean;
  isNonJson?: boolean;
  isMissingKey?: boolean;
  isInvalidInput?: boolean;
  isDuplicate?: boolean;
  isServicePaused?: boolean;
  isCustomerCreditError?: boolean;
  isQuotaError?: boolean;
  isDatabaseError?: boolean;
  providerCharged?: boolean | null;
}

function sanitizeText(value: string | null | undefined, maxLen = 220): string {
  if (!value) return "";
  return value
    // Scrub any accidentally echoed Bearer tokens or long hex API keys
    .replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\b[a-f0-9]{32,128}\b/gi, "[REDACTED_KEY]")
    .replace(/apikey=[^&\s]+/gi, "apikey=[REDACTED]")
    .trim()
    .slice(0, maxLen);
}

/**
 * Classifies an error deterministically using HTTP status + documented provider message codes.
 * Free-form text is only inspected as a secondary hint for well-defined cases and NEVER
 * defaults unrelated errors to INSUFFICIENT_BALANCE.
 */
export function classifyProviderError(input: ClassifyErrorInput): ClassifiedError {
  const providerLabel =
    input.providerName === "way2api"
      ? "Way2API"
      : input.providerName === "datayuge"
        ? "Datayuge"
        : input.providerName;
  const codeRaw = (input.providerMessageCode || "").trim().toUpperCase();
  const msgClean = sanitizeText(input.providerMessage);
  const msgLower = msgClean.toLowerCase();
  const http = input.httpStatus ?? null;

  // 1. Explicit internal pre-flight conditions
  if (input.isServicePaused) {
    return {
      code: "API_SERVICE_PAUSED",
      severity: "WARNING",
      userMessage: "The verification service is temporarily paused. Please try again later.",
      adminMessage: `${providerLabel} endpoint is manually paused in API Control Center.`,
      recommendedAction: "Resume the API service from API Control Center when ready.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (input.isCustomerCreditError) {
    return {
      code: "CUSTOMER_INSUFFICIENT_CREDITS",
      severity: "WARNING",
      userMessage: "You do not have enough credits to complete this request.",
      adminMessage: msgClean || "Agency/customer NumberIQ wallet credits are insufficient.",
      recommendedAction: "Top up the agency NumberIQ wallet or adjust credit limits in Billing.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: true,
      isCredentialIssue: false,
    };
  }

  if (input.isQuotaError) {
    return {
      code: "QUOTA_EXCEEDED",
      severity: "WARNING",
      userMessage: "Your usage limit has been reached. Please contact your administrator.",
      adminMessage: msgClean || "Internal daily/monthly request quota reached.",
      recommendedAction: "Increase configured usage limits or wait for the next quota window.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (input.isDuplicate) {
    return {
      code: "DUPLICATE_REQUEST",
      severity: "INFO",
      userMessage: "Your request is being processed. Please check its status before submitting again.",
      adminMessage: msgClean || "Duplicate concurrent request blocked by in-flight deduplication.",
      recommendedAction: "Wait for the original in-flight request to complete.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (input.isDatabaseError) {
    return {
      code: "DATABASE_ERROR",
      severity: "CRITICAL",
      userMessage: "We could not save your verification result right now. Please try again shortly.",
      adminMessage: msgClean || "Database transaction failed while persisting verification state.",
      recommendedAction: "Inspect database health, disk space, and lock status in server logs.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: true,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (input.isMissingKey || codeRaw === "MISSING_API_KEY") {
    return {
      code: "MISSING_API_KEY",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} API key is missing (code: MISSING_API_KEY).`,
      recommendedAction: "Add the valid API key in API Configuration or environment variables.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: true,
    };
  }

  if (input.isInvalidInput || codeRaw === "INVALID_INPUT" || http === 400) {
    return {
      code: "INVALID_MOBILE_NUMBER",
      severity: "INFO",
      userMessage: "Please enter a valid mobile number.",
      adminMessage: `${providerLabel} rejected input (${codeRaw || `HTTP ${http || 400}`}): ${msgClean || "Invalid input"}.`,
      recommendedAction: "Verify the 10-digit Indian mobile number format before retrying.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 2. Ambiguous timeouts MUST be reconciled before retry (request may have reached provider & been charged)
  if (input.isTimeout) {
    return {
      code: "REQUEST_TIMEOUT",
      severity: "WARNING",
      userMessage: "Your request is being processed. Please check its status before submitting again.",
      adminMessage: `${providerLabel} request timed out before response arrived. Billing status is UNKNOWN until reconciled. ${msgClean}`.trim(),
      recommendedAction: `Reconcile this transaction against ${providerLabel} order history before retrying to avoid double billing.`,
      retryEligible: false,
      tripsCircuitBreaker: true,
      requiresReconciliation: true,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (input.isNetworkError) {
    return {
      code: "NETWORK_ERROR",
      severity: "ERROR",
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `Network error contacting ${providerLabel}: ${msgClean || "Connection failed"}.`,
      recommendedAction: "Check outbound network connectivity and provider status; reconcile if request may have left the host.",
      retryEligible: input.providerCharged === false,
      tripsCircuitBreaker: true,
      requiresReconciliation: input.providerCharged === null || input.providerCharged === undefined,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 3. Authentication & IP restrictions (strictly separated from balance errors!)
  if (codeRaw === "IP_NOT_ALLOWED" || codeRaw === "IP_RESTRICTED" || (http === 401 && msgLower.includes("ip"))) {
    return {
      code: "IP_RESTRICTION",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} rejected the server IP address (${codeRaw || `HTTP ${http}`}): ${msgClean}`.trim(),
      recommendedAction: `Allowlist the outbound Render/server IP address in your ${providerLabel} dashboard.`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: true,
    };
  }

  if (codeRaw === "INVALID_API_KEY" || codeRaw === "UNAUTHORIZED" || http === 401) {
    return {
      code: "INVALID_API_KEY",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} rejected the API key (${codeRaw || "HTTP 401"}): ${msgClean || "Invalid or expired API key"}.`,
      recommendedAction: `Verify or rotate your ${providerLabel} API key in API Configuration (and check IP whitelist).`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: true,
    };
  }

  // 4. Trial credits vs provider wallet balance (only when explicitly confirmed by provider code/HTTP 402)
  if (codeRaw === "TRIAL_EXHAUSTED" || codeRaw === "TRIAL_CREDITS_EXHAUSTED") {
    return {
      code: "TRIAL_CREDITS_EXHAUSTED",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} confirmed free trial credits are exhausted (${codeRaw}): ${msgClean}`.trim(),
      recommendedAction: `Add prepaid balance in your ${providerLabel} dashboard to continue live verifications.`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: true,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (
    codeRaw === "INSUFFICIENT_BALANCE" ||
    http === 402 ||
    (codeRaw === "" &&
      /\b(insufficient\s+balance|balance\s+is\s+(?:too\s+)?low|please\s+recharge\s+your\s+account)\b/i.test(msgClean))
  ) {
    return {
      code: "PROVIDER_INSUFFICIENT_BALANCE",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} reported insufficient provider wallet balance (${codeRaw || `HTTP ${http || 402}`}): ${msgClean || "Wallet balance is below endpoint price"}.`,
      recommendedAction: `Recharge your ${providerLabel} provider wallet at app.way2api.com (do not confuse with NumberIQ customer credits).`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: true,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 5. Subscription / Permissions
  if (codeRaw === "NO_SUBSCRIPTION" || codeRaw === "SUBSCRIPTION_REQUIRED" || codeRaw === "API_SUBSCRIPTION_UNAVAILABLE") {
    return {
      code: "API_SUBSCRIPTION_UNAVAILABLE",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} subscription unavailable (${codeRaw}): ${msgClean}`.trim(),
      recommendedAction: `Activate or renew this API endpoint subscription in your ${providerLabel} account.`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: true,
    };
  }

  if (codeRaw === "NO_API_ACCESS" || http === 403) {
    return {
      code: "API_PERMISSION_DENIED",
      severity: "CRITICAL",
      userMessage: "The verification service is temporarily unavailable. Please try again later.",
      adminMessage: `${providerLabel} denied access (${codeRaw || "HTTP 403"}): ${msgClean || "Account is not authorized for this endpoint"}.`,
      recommendedAction: `Enable permission for this endpoint in your ${providerLabel} account settings.`,
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: true,
    };
  }

  // 6. Rate limiting
  if (codeRaw === "RATE_LIMIT_EXCEEDED" || http === 429) {
    return {
      code: "RATE_LIMIT_EXCEEDED",
      severity: "WARNING",
      userMessage: "The verification service is busy. Please try again in a moment.",
      adminMessage: `${providerLabel} rate limit reached (${codeRaw || "HTTP 429"}): ${msgClean || "Too many requests"}.`,
      recommendedAction: "Reduce concurrency or pacing rate; respect provider Retry-After header.",
      retryEligible: true,
      tripsCircuitBreaker: false,
      requiresReconciliation: false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 7. Definitive No Record / Verification Failed (check charged flag independently!)
  if (codeRaw === "NO_RECORD_FOUND" || codeRaw === "NOT_FOUND" || http === 404) {
    return {
      code: "NO_RECORD_FOUND",
      severity: "INFO",
      userMessage: "No matching record was found for this request.",
      adminMessage: `${providerLabel} returned no record (${codeRaw || `HTTP ${http}`}): ${msgClean || "No matching record"}. Charged: ${input.providerCharged === null || input.providerCharged === undefined ? "UNKNOWN" : input.providerCharged ? "YES" : "NO"}.`,
      recommendedAction: "Do not retry; verify the number directly if needed.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: input.providerCharged === null || input.providerCharged === undefined,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  if (codeRaw === "VERIFICATION_FAILED" || http === 422) {
    return {
      code: "VERIFICATION_FAILED",
      severity: "WARNING",
      userMessage: "No matching record was found for this request.",
      adminMessage: `${providerLabel} verification failed (${codeRaw || "HTTP 422"}): ${msgClean || "Upstream verification failure"}. Charged: ${input.providerCharged === null || input.providerCharged === undefined ? "UNKNOWN" : input.providerCharged ? "YES" : "NO"}.`,
      recommendedAction: "Check provider order_id and charged flag before deciding to retry.",
      retryEligible: false,
      tripsCircuitBreaker: false,
      requiresReconciliation: input.providerCharged === null || input.providerCharged === undefined,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 8. Malformed / Non-JSON / Unexpected response
  if (input.isNonJson || codeRaw === "NON_JSON_RESPONSE" || codeRaw === "UNEXPECTED_RESPONSE") {
    return {
      code: "INVALID_API_RESPONSE",
      severity: "ERROR",
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `${providerLabel} returned invalid/non-JSON response (HTTP ${http ?? "N/A"}): ${msgClean || "Unexpected payload format"}.`,
      recommendedAction: `Verify the configured endpoint path and check ${providerLabel} uptime/status.`,
      retryEligible: http !== null && http >= 500 && input.providerCharged === false,
      tripsCircuitBreaker: http !== null && http >= 500,
      requiresReconciliation: input.providerCharged !== false,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 9. Provider Server Outage (5xx)
  if (http !== null && http >= 500) {
    return {
      code: "PROVIDER_UNAVAILABLE",
      severity: "ERROR",
      userMessage: "The verification service is temporarily experiencing technical difficulties.",
      adminMessage: `${providerLabel} server error (HTTP ${http}${codeRaw ? `, ${codeRaw}` : ""}): ${msgClean || "Upstream outage"}.`,
      recommendedAction: `Wait for ${providerLabel} to recover; retries use exponential backoff with jitter.`,
      retryEligible: input.providerCharged !== true,
      tripsCircuitBreaker: true,
      requiresReconciliation: input.providerCharged === null || input.providerCharged === undefined,
      isProviderBalanceIssue: false,
      isCustomerCreditIssue: false,
      isCredentialIssue: false,
    };
  }

  // 10. Safe Fallback — NEVER misclassify unknown errors as INSUFFICIENT_BALANCE
  return {
    code: "UNKNOWN_PROVIDER_ERROR",
    severity: "ERROR",
    userMessage: "The verification service is temporarily experiencing technical difficulties.",
    adminMessage: `${providerLabel} returned an unrecognized error (HTTP ${http ?? "N/A"}, code: ${codeRaw || "NONE"}): ${msgClean || "No details provided"}.`,
    recommendedAction: `Inspect sanitized response diagnostics and ${providerLabel} order history.`,
    retryEligible: false,
    tripsCircuitBreaker: false,
    requiresReconciliation: input.providerCharged !== false,
    isProviderBalanceIssue: false,
    isCustomerCreditIssue: false,
    isCredentialIssue: false,
  };
}
