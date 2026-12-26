import { describe, it, expect, vi, afterEach } from "vitest";
import {
  executeNumverifyLookup,
  mapNumverifyError,
  validateNumverifyBaseUrl,
} from "../lib/numverify";
import { executeOfflineValidationLookup } from "../lib/libphonenumber-adapter";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Numverify Host Allowlist", () => {
  it("allows apilayer.net and api.apilayer.com HTTPS hosts", () => {
    expect(validateNumverifyBaseUrl("https://apilayer.net/api").valid).toBe(true);
    expect(validateNumverifyBaseUrl("https://api.apilayer.com/number_verification").valid).toBe(true);
  });

  it("rejects HTTP or untrusted hosts", () => {
    expect(validateNumverifyBaseUrl("http://apilayer.net/api").valid).toBe(false);
    expect(validateNumverifyBaseUrl("https://evil.example.com/api").valid).toBe(false);
  });
});

describe("Numverify Error Mapping (Independent from Way2API)", () => {
  it("maps error code 101 (invalid_access_key) without mentioning Way2API", () => {
    const err = mapNumverifyError(
      { code: 101, type: "invalid_access_key", info: "You have not supplied a valid API Access Key." },
      200
    );
    expect(err.internalCode).toBe("INVALID_API_KEY");
    expect(err.adminMessage).toContain("Numverify");
    expect(err.adminMessage).not.toMatch(/way2api/i);
    expect(err.isRetryable).toBe(false);
  });

  it("maps 104 usage_limit_reached, 105 https_access_restricted, 106 rate_limit_reached", () => {
    expect(mapNumverifyError({ code: 104, type: "usage_limit_reached" }, 200).internalCode).toBe(
      "USAGE_LIMIT_REACHED"
    );
    expect(mapNumverifyError({ code: 105, type: "https_access_restricted" }, 200).internalCode).toBe(
      "HTTPS_ACCESS_RESTRICTED"
    );
    const rate = mapNumverifyError({ code: 106, type: "rate_limit_reached" }, 429);
    expect(rate.internalCode).toBe("RATE_LIMIT_EXCEEDED");
    expect(rate.isRetryable).toBe(true);
  });
});

describe("Numverify Adapter Execution (Mocked)", () => {
  it("sends direct access_key query param and normalizes valid Numverify response", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          valid: true,
          number: "919876543210",
          local_format: "09876543210",
          international_format: "+919876543210",
          country_prefix: "+91",
          country_code: "IN",
          country_name: "India (Republic of)",
          location: "Mumbai",
          carrier: "Reliance Jio Infocomm Ltd.",
          line_type: "mobile",
        }),
        { status: 200 }
      )
    );

    const res = await executeNumverifyLookup("9876543210", {
      providerName: "numverify",
      baseUrl: "https://apilayer.net/api",
      apiPath: "/validate",
      apiKey: "nv_test_key_123456",
      accountType: "DIRECT",
      countryCode: "IN",
      timeoutMs: 10000,
      maxConcurrency: 1,
      rateLimitPerMinute: 60,
      retryLimit: 1,
      demoMode: false,
      isEnabled: true,
    });

    const calledUrl = String(fetchSpy.mock.calls[0][0]);
    expect(calledUrl).toContain("https://apilayer.net/api/validate");
    expect(calledUrl).toContain("access_key=nv_test_key_123456");
    expect(calledUrl).not.toContain("way2api.com");

    expect(res.success).toBe(true);
    expect(res.providerName).toBe("numverify");
    expect(res.normalizedOperator).toBe("Reliance Jio");
    expect(res.numberType).toBe("mobile");
    expect(res.mnpStatus).toBe("Not Provided by This Provider");
    expect(res.numverifyFields?.countryCode).toBe("IN");
  });

  it("handles HTTP 200 with success:false error body cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: false,
          error: {
            code: 101,
            type: "invalid_access_key",
            info: "Invalid access_key provided.",
          },
        }),
        { status: 200 }
      )
    );

    const res = await executeNumverifyLookup("9876543210", {
      providerName: "numverify",
      baseUrl: "https://apilayer.net/api",
      apiPath: "/validate",
      apiKey: "bad_key",
      accountType: "DIRECT",
      countryCode: "IN",
      timeoutMs: 10000,
      maxConcurrency: 1,
      rateLimitPerMinute: 60,
      retryLimit: 1,
      demoMode: false,
      isEnabled: true,
    });

    expect(res.success).toBe(false);
    expect(res.providerName).toBe("numverify");
    expect(res.errorCode).toBe("INVALID_API_KEY");
    expect(res.adminMessage).not.toMatch(/way2api/i);
    expect(res.billingStatus).toBe("UNCHARGED");
  });

  it("uses apikey header for APILayer marketplace accounts", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({ valid: true, carrier: "Bharti Airtel", line_type: "mobile" }),
        { status: 200 }
      )
    );

    await executeNumverifyLookup("9876543210", {
      providerName: "numverify",
      baseUrl: "https://api.apilayer.com/number_verification",
      apiPath: "/validate",
      apiKey: "apilayer_mkt_key",
      accountType: "APILAYER_MARKETPLACE",
      countryCode: "IN",
      timeoutMs: 10000,
      maxConcurrency: 1,
      rateLimitPerMinute: 60,
      retryLimit: 1,
      demoMode: false,
      isEnabled: true,
    });

    const opts = fetchSpy.mock.calls[0][1] as RequestInit;
    const headers = opts.headers as Record<string, string>;
    expect(headers.apikey).toBe("apilayer_mkt_key");
    expect(headers.Authorization).toBeUndefined();
  });
});

describe("Google libphonenumber Offline Adapter", () => {
  it("validates valid Indian mobile number without external calls", () => {
    const res = executeOfflineValidationLookup("+91 98765 43210");
    expect(res.success).toBe(true);
    expect(res.providerName).toBe("libphonenumber");
    expect(res.normalizedOperator).toBe("Not Provided by This Provider");
    expect(res.mnpStatus).toBe("Not Provided by This Provider");
    expect(res.billingStatus).toBe("UNCHARGED");
  });

  it("rejects invalid number format", () => {
    const res = executeOfflineValidationLookup("12345");
    expect(res.success).toBe(false);
    expect(res.errorCode).toBe("INVALID_MOBILE_NUMBER");
  });
});
