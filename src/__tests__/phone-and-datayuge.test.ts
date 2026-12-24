import { describe, it, expect } from "vitest";
import {
  normalizeIndianMobile,
  normalizeOperatorName,
  sanitizeSpreadsheetCell,
  detectMobileColumns,
} from "../lib/phone";
import {
  parseDatayugeResponse,
  validateDatayugeBaseUrl,
  runDemoOperatorLookup,
} from "../lib/datayuge";
import {
  parseWay2ApiResponse,
  validateWay2ApiBaseUrl,
  runDemoWay2ApiLookup,
} from "../lib/way2api";
import { encryptSecret, decryptSecret } from "../lib/crypto";

describe("Indian mobile number normalization", () => {
  it("normalizes +91, 91, 0, spaces and hyphens", () => {
    expect(normalizeIndianMobile("+91 98765 43210").normalized).toBe("9876543210");
    expect(normalizeIndianMobile("919876543210").normalized).toBe("9876543210");
    expect(normalizeIndianMobile("09876543210").normalized).toBe("9876543210");
    expect(normalizeIndianMobile("98765-43210").normalized).toBe("9876543210");
    expect(normalizeIndianMobile("9876543210").isValid).toBe(true);
  });

  it("rejects invalid lengths, prefixes, and non-Indian codes", () => {
    expect(normalizeIndianMobile("12345").isValid).toBe(false);
    expect(normalizeIndianMobile("5876543210").isValid).toBe(false);
    expect(normalizeIndianMobile("+1 415 555 2671").isValid).toBe(false);
    expect(normalizeIndianMobile("").isEmpty).toBe(true);
    expect(normalizeIndianMobile("98765abcde").isValid).toBe(false);
  });

  it("recovers Excel scientific notation", () => {
    expect(normalizeIndianMobile("9.87654321E+09").normalized).toBe("9876543210");
  });
});

describe("Operator normalization and spreadsheet security", () => {
  it("merges Vodafone and Idea into Vodafone Idea (Vi)", () => {
    expect(normalizeOperatorName("Vodafone")).toBe("Vodafone Idea (Vi)");
    expect(normalizeOperatorName("Idea")).toBe("Vodafone Idea (Vi)");
    expect(normalizeOperatorName("Vi")).toBe("Vodafone Idea (Vi)");
    expect(normalizeOperatorName("Airtel")).toBe("Bharti Airtel");
    expect(normalizeOperatorName("Jio")).toBe("Reliance Jio");
    expect(normalizeOperatorName("BSNL")).toBe("BSNL");
  });

  it("neutralizes spreadsheet formula injection", () => {
    expect(sanitizeSpreadsheetCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(sanitizeSpreadsheetCell("+123")).toBe("'+123");
    expect(sanitizeSpreadsheetCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell("Airtel")).toBe("Airtel");
  });

  it("detects common mobile number column names", () => {
    const cols = detectMobileColumns(["Customer ID", "Full Name", "Customer Mobile", "City"]);
    expect(cols).toEqual(["Customer Mobile"]);
  });
});

describe("Datayuge API adapter", () => {
  it("parses V4 flat responses", () => {
    const parsed = parseDatayugeResponse({ operator: "Airtel", circle: "Karnataka" }, "V4");
    expect(parsed.ok).toBe(true);
    expect(parsed.rawOperator).toBe("Airtel");
    expect(parsed.telecomCircle).toBe("Karnataka");
  });

  it("parses V1 wrapped responses", () => {
    const parsed = parseDatayugeResponse(
      { success: true, data: { operator: "Jio", circle: "Mumbai" } },
      "V1"
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.rawOperator).toBe("Jio");
    expect(parsed.telecomCircle).toBe("Mumbai");
  });

  it("handles Datayuge error responses", () => {
    const errAuth = parseDatayugeResponse(
      { error: "Invalid API Key or the Resource is not active for this Key." },
      "V4"
    );
    expect(errAuth.ok).toBe(false);
    expect(errAuth.errorCode).toBe("INVALID_API_KEY");

    const errNum = parseDatayugeResponse(
      { message: "incorrect mobile number", success: false },
      "V1"
    );
    expect(errNum.ok).toBe(false);
    expect(errNum.errorCode).toBe("INVALID_MOBILE_NUMBER");
  });

  it("enforces SSRF allowlist on base URLs", () => {
    expect(validateDatayugeBaseUrl("https://api.datayuge.com").valid).toBe(true);
    expect(validateDatayugeBaseUrl("http://api.datayuge.com").valid).toBe(false);
    expect(validateDatayugeBaseUrl("https://evil.example.com").valid).toBe(false);
    expect(validateDatayugeBaseUrl("http://169.254.169.254/latest/meta-data").valid).toBe(false);
  });

  it("labels Demo Mode responses clearly", () => {
    const res = runDemoOperatorLookup("9876543210", "V4");
    expect(res.lookupMode).toBe("DEMO");
    expect(res.success).toBe(true);
    expect(res.rawResponse?._demo).toBe(true);
  });
});

describe("Way2API adapter", () => {
  it("parses official Way2API Operator & Circle response including type and order_id", () => {
    const parsed = parseWay2ApiResponse({
      status: "SUCCESS",
      status_code: 200,
      charged: true,
      success: true,
      message_code: "OK",
      order_id: "W2A1739512345abcdef01",
      data: {
        result: {
          mobile_number: "9876543210",
          operator: "Jio",
          circle: "Karnataka",
          type: "Prepaid",
        },
      },
    });
    expect(parsed.ok).toBe(true);
    expect(parsed.rawOperator).toBe("Jio");
    expect(parsed.telecomCircle).toBe("Karnataka");
    expect(parsed.numberType).toBe("Prepaid");
    expect(parsed.charged).toBe(true);
    expect(parsed.orderId).toBe("W2A1739512345abcdef01");
  });

  it("handles Way2API error responses", () => {
    const parsed = parseWay2ApiResponse({
      status: "FAILED",
      success: false,
      charged: false,
      message_code: "INVALID_TOKEN",
      message: "Unauthorized API token",
    });
    expect(parsed.ok).toBe(false);
    expect(parsed.charged).toBe(false);
    expect(parsed.errorCode).toBe("INVALID_TOKEN");
  });

  it("enforces SSRF allowlist on Way2API base URL", () => {
    expect(validateWay2ApiBaseUrl("https://app.way2api.com").valid).toBe(true);
    expect(validateWay2ApiBaseUrl("http://app.way2api.com").valid).toBe(false);
    expect(validateWay2ApiBaseUrl("https://evil.example.com").valid).toBe(false);
  });

  it("labels Way2API Demo Mode responses clearly", () => {
    const res = runDemoWay2ApiLookup("9876543210");
    expect(res.lookupMode).toBe("DEMO");
    expect(res.providerName).toBe("way2api-demo");
    expect(res.charged).toBe(false);
    expect(res.rawResponse?._demo).toBe(true);
    expect(["Prepaid", "Postpaid"]).toContain(res.numberType);
  });
});

describe("Credential encryption", () => {
  it("encrypts and decrypts secrets round-trip", () => {
    const secret = "dyg_test_api_key_998877";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(decryptSecret(encrypted)).toBe(secret);
  });
});
