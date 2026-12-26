import { describe, it, expect, beforeEach } from "vitest";
import { classifyProviderError } from "../lib/error-classifier";
import {
  normalizeWay2ApiResult,
  sanitizeProviderPayload,
  deriveBillingStatus,
} from "../lib/response-normalizer";
import {
  calculateBackoffMs,
  getProviderCircuitStatus,
  parseRetryAfterMs,
  recordProviderFailure,
  recordProviderSuccess,
  resetProviderCircuit,
  runWithInFlightDedupe,
} from "../lib/resilience";

describe("Way2API Error Classification Engine", () => {
  it("classifies INVALID_API_KEY (401) separately from INSUFFICIENT_BALANCE", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 401,
      providerMessageCode: "INVALID_API_KEY",
      providerMessage: "Invalid API key provided",
    });
    expect(res.code).toBe("INVALID_API_KEY");
    expect(res.isCredentialIssue).toBe(true);
    expect(res.isProviderBalanceIssue).toBe(false);
    expect(res.retryEligible).toBe(false);
    expect(res.userMessage).not.toMatch(/api key|401|way2api/i);
  });

  it("classifies IP_RESTRICTION (401 + IP hint)", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 401,
      providerMessage: "IP address not allowed for this key",
    });
    expect(res.code).toBe("IP_RESTRICTION");
    expect(res.isCredentialIssue).toBe(true);
    expect(res.isProviderBalanceIssue).toBe(false);
  });

  it("classifies MISSING_API_KEY", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      isMissingKey: true,
    });
    expect(res.code).toBe("MISSING_API_KEY");
    expect(res.retryEligible).toBe(false);
  });

  it("classifies PROVIDER_INSUFFICIENT_BALANCE (402) distinctly from customer credits", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 402,
      providerMessageCode: "INSUFFICIENT_BALANCE",
      providerMessage: "Insufficient balance. Please recharge your account.",
    });
    expect(res.code).toBe("PROVIDER_INSUFFICIENT_BALANCE");
    expect(res.isProviderBalanceIssue).toBe(true);
    expect(res.isCustomerCreditIssue).toBe(false);
    expect(res.retryEligible).toBe(false);
    expect(res.userMessage).toBe(
      "The verification service is temporarily unavailable. Please try again later."
    );
  });

  it("classifies CUSTOMER_INSUFFICIENT_CREDITS distinctly from provider balance", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      isCustomerCreditError: true,
    });
    expect(res.code).toBe("CUSTOMER_INSUFFICIENT_CREDITS");
    expect(res.isCustomerCreditIssue).toBe(true);
    expect(res.isProviderBalanceIssue).toBe(false);
    expect(res.userMessage).toBe(
      "You do not have enough credits to complete this request."
    );
  });

  it("classifies TRIAL_CREDITS_EXHAUSTED only when explicitly confirmed", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      providerMessageCode: "TRIAL_EXHAUSTED",
      providerMessage: "Free trial credits exhausted",
    });
    expect(res.code).toBe("TRIAL_CREDITS_EXHAUSTED");
    expect(res.isProviderBalanceIssue).toBe(true);
  });

  it("classifies NO_API_ACCESS (403) as permission denied, NOT balance error", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 403,
      providerMessageCode: "NO_API_ACCESS",
      providerMessage: "Endpoint not subscribed",
    });
    expect(res.code).toBe("API_PERMISSION_DENIED");
    expect(res.isProviderBalanceIssue).toBe(false);
    expect(res.isCredentialIssue).toBe(true);
    expect(res.retryEligible).toBe(false);
  });

  it("NEVER maps unknown errors to INSUFFICIENT_BALANCE", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 418,
      providerMessageCode: "WEIRD_STATUS",
      providerMessage: "Something unexpected about credit score",
    });
    expect(res.code).toBe("UNKNOWN_PROVIDER_ERROR");
    expect(res.isProviderBalanceIssue).toBe(false);
  });

  it("classifies INVALID_INPUT (400), NO_RECORD_FOUND (404), VERIFICATION_FAILED (422)", () => {
    expect(
      classifyProviderError({ providerName: "way2api", httpStatus: 400, providerMessageCode: "INVALID_INPUT" }).code
    ).toBe("INVALID_MOBILE_NUMBER");
    expect(
      classifyProviderError({ providerName: "way2api", httpStatus: 404, providerMessageCode: "NO_RECORD_FOUND", providerCharged: true }).code
    ).toBe("NO_RECORD_FOUND");
    expect(
      classifyProviderError({ providerName: "way2api", httpStatus: 422, providerMessageCode: "VERIFICATION_FAILED", providerCharged: true }).code
    ).toBe("VERIFICATION_FAILED");
  });

  it("marks REQUEST_TIMEOUT as non-retryable and requiring reconciliation", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      isTimeout: true,
    });
    expect(res.code).toBe("REQUEST_TIMEOUT");
    expect(res.retryEligible).toBe(false);
    expect(res.requiresReconciliation).toBe(true);
    expect(res.tripsCircuitBreaker).toBe(true);
  });

  it("classifies HTTP 429 as retryEligible without tripping circuit breaker", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 429,
      providerMessageCode: "RATE_LIMIT_EXCEEDED",
    });
    expect(res.code).toBe("RATE_LIMIT_EXCEEDED");
    expect(res.retryEligible).toBe(true);
    expect(res.tripsCircuitBreaker).toBe(false);
  });

  it("classifies HTTP 500 and 503 as PROVIDER_UNAVAILABLE", () => {
    const r500 = classifyProviderError({ providerName: "way2api", httpStatus: 500, providerCharged: false });
    const r503 = classifyProviderError({ providerName: "way2api", httpStatus: 503, providerCharged: false });
    expect(r500.code).toBe("PROVIDER_UNAVAILABLE");
    expect(r503.code).toBe("PROVIDER_UNAVAILABLE");
    expect(r500.tripsCircuitBreaker).toBe(true);
    expect(r500.retryEligible).toBe(true);
  });

  it("sanitizes accidentally leaked Bearer tokens or hex API keys from diagnostics", () => {
    const res = classifyProviderError({
      providerName: "way2api",
      httpStatus: 401,
      providerMessage: "Bad header Bearer abcdef1234567890abcdef and key 0123456789abcdef0123456789abcdef0123456789abcdef",
    });
    expect(res.adminMessage).not.toContain("abcdef1234567890abcdef");
    expect(res.adminMessage).toContain("[REDACTED]");
  });
});

describe("Way2API Response Normalizer", () => {
  it("normalizes successful charged response with unknown exact amount", () => {
    const raw = JSON.stringify({
      status: "SUCCESS",
      status_code: 200,
      charged: true,
      success: true,
      message_code: "OK",
      order_id: "W2A_1001",
      data: {
        result: {
          mobile_number: "9876543210",
          operator: "Jio",
          circle: "Karnataka",
          type: "Prepaid",
        },
      },
    });
    const out = normalizeWay2ApiResult({
      requestId: "req_1",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: 200,
      rawText: raw,
      responseTimeMs: 120,
      lookupMode: "LIVE",
    });
    expect(out.success).toBe(true);
    expect(out.billingStatus).toBe("CHARGED");
    expect(out.providerCharged).toBe(true);
    expect(out.actualChargePaise).toBeNull(); // Never fabricate unknown currency amount
    expect(out.providerOrderId).toBe("W2A_1001");
    expect(out.normalizedOperator).toBe("Reliance Jio");
    expect(out.telecomCircle).toBe("Karnataka");
  });

  it("normalizes successful free/uncharged response", () => {
    const raw = JSON.stringify({
      status: "SUCCESS",
      charged: false,
      success: true,
      message_code: "OK",
      data: { result: { operator: "Airtel", circle: "Mumbai", type: "Postpaid" } },
    });
    const out = normalizeWay2ApiResult({
      requestId: "req_2",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: 200,
      rawText: raw,
      responseTimeMs: 90,
      lookupMode: "LIVE",
    });
    expect(out.success).toBe(true);
    expect(out.billingStatus).toBe("UNCHARGED");
    expect(out.providerCharged).toBe(false);
  });

  it("preserves charged=true on negative 422 verification failure", () => {
    const raw = JSON.stringify({
      status: "FAILED",
      charged: true,
      success: false,
      message_code: "VERIFICATION_FAILED",
      message: "Number could not be verified",
      order_id: "W2A_1002",
    });
    const out = normalizeWay2ApiResult({
      requestId: "req_3",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: 422,
      rawText: raw,
      responseTimeMs: 210,
      lookupMode: "LIVE",
    });
    expect(out.success).toBe(false);
    expect(out.internalErrorCode).toBe("VERIFICATION_FAILED");
    expect(out.providerCharged).toBe(true);
    expect(out.billingStatus).toBe("CHARGED");
  });

  it("preserves charged=false on negative 422 invalid input", () => {
    const raw = JSON.stringify({
      status: "FAILED",
      charged: false,
      success: false,
      message_code: "INVALID_INPUT",
      message: "Invalid mobile number",
    });
    const out = normalizeWay2ApiResult({
      requestId: "req_4",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: 422,
      rawText: raw,
      responseTimeMs: 40,
      lookupMode: "LIVE",
    });
    expect(out.success).toBe(false);
    expect(out.billingStatus).toBe("UNCHARGED");
    expect(out.providerCharged).toBe(false);
  });

  it("handles malformed HTML/non-JSON response without crashing", () => {
    const out = normalizeWay2ApiResult({
      requestId: "req_5",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: 502,
      rawText: "<html><body>502 Bad Gateway</body></html>",
      responseTimeMs: 300,
      lookupMode: "LIVE",
    });
    expect(out.success).toBe(false);
    expect(out.internalErrorCode).toBe("INVALID_API_RESPONSE");
    expect(out.billingStatus).toBe("CHARGE_UNKNOWN");
    expect(out.requiresReconciliation).toBe(true);
  });

  it("handles missing charged field safely as CHARGE_UNKNOWN", () => {
    expect(deriveBillingStatus({ lookupMode: "LIVE", success: true, charged: null, httpStatus: 200 })).toBe(
      "CHARGE_UNKNOWN"
    );
    expect(deriveBillingStatus({ lookupMode: "DEMO", success: true, charged: null, httpStatus: 200 })).toBe(
      "UNCHARGED"
    );
  });

  it("handles timeout as CHARGE_UNKNOWN with reconciliation required", () => {
    const out = normalizeWay2ApiResult({
      requestId: "req_6",
      apiEndpoint: "/api/v1/operator-circle/check",
      httpStatus: null,
      rawText: null,
      responseTimeMs: 30000,
      lookupMode: "LIVE",
      isTimeout: true,
    });
    expect(out.internalErrorCode).toBe("REQUEST_TIMEOUT");
    expect(out.billingStatus).toBe("CHARGE_UNKNOWN");
    expect(out.requiresReconciliation).toBe(true);
  });

  it("sanitizes secret keys from stored provider payload", () => {
    const clean = sanitizeProviderPayload({
      status: "FAILED",
      api_key: "super-secret",
      nested: { authorization: "Bearer secret123", ok: true },
    });
    expect(clean?.api_key).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>)?.authorization).toBe("[REDACTED]");
    expect((clean?.nested as Record<string, unknown>)?.ok).toBe(true);
  });
});

describe("Resilience: Circuit Breaker, Backoff, Retry-After & In-Flight Deduplication", () => {
  beforeEach(() => {
    resetProviderCircuit("way2api");
  });

  it("opens circuit breaker after 5 consecutive outages and recovers on success", () => {
    for (let i = 0; i < 4; i++) {
      recordProviderFailure("way2api", "PROVIDER_UNAVAILABLE");
    }
    expect(getProviderCircuitStatus("way2api").isOpen).toBe(false);

    recordProviderFailure("way2api", "PROVIDER_UNAVAILABLE");
    expect(getProviderCircuitStatus("way2api").isOpen).toBe(true);

    recordProviderSuccess("way2api");
    expect(getProviderCircuitStatus("way2api").isOpen).toBe(false);
    expect(getProviderCircuitStatus("way2api").consecutiveFailures).toBe(0);
  });

  it("parses Retry-After header seconds correctly", () => {
    expect(parseRetryAfterMs("5")).toBe(5000);
    expect(parseRetryAfterMs(null)).toBeNull();
  });

  it("computes exponential backoff with bounded jitter", () => {
    const d0 = calculateBackoffMs(0, { baseMs: 1000, jitter: false });
    const d2 = calculateBackoffMs(2, { baseMs: 1000, jitter: false });
    expect(d0).toBe(1000);
    expect(d2).toBe(4000);
    const dRetry = calculateBackoffMs(0, { retryAfterMs: 2500 });
    expect(dRetry).toBe(2500);
  });

  it("deduplicates concurrent in-flight requests to prevent double billing", async () => {
    let calls = 0;
    const work = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { ok: true, id: calls };
    };

    const [a, b] = await Promise.all([
      runWithInFlightDedupe("way2api:LIVE:ag1:9876543210", work),
      runWithInFlightDedupe("way2api:LIVE:ag1:9876543210", work),
    ]);

    expect(calls).toBe(1);
    expect(a.result).toEqual(b.result);
    expect(a.deduplicated || b.deduplicated).toBe(true);
  });
});
