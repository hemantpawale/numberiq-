import { describe, it, expect } from "vitest";
import {
  canFailoverSafely,
  deriveProviderHealthStatus,
  selectOrderedProviders,
  type ProviderCandidate,
  type RoutingRule,
} from "../lib/routing-engine";

const way2api: ProviderCandidate = {
  providerName: "way2api",
  displayName: "Way2API",
  isEnabled: true,
  hasApiKey: true,
  isPaused: false,
  supportedServices: ["operator-circle", "operator-lookup"],
  priority: 1,
  unitCostPaise: 50,
  avgResponseMs: 320,
  successRatePct: 98.5,
  circuitOpen: false,
  healthStatus: "CONNECTED",
  balancePaise: 10000,
  lowBalanceThresholdPaise: 1000,
};

const datayuge: ProviderCandidate = {
  providerName: "datayuge",
  displayName: "Datayuge",
  isEnabled: true,
  hasApiKey: true,
  isPaused: false,
  supportedServices: ["operator-lookup"],
  priority: 2,
  unitCostPaise: 30,
  avgResponseMs: 180,
  successRatePct: 99.2,
  circuitOpen: false,
  healthStatus: "CONNECTED",
  balancePaise: null,
  lowBalanceThresholdPaise: null,
};

const baseRule: RoutingRule = {
  id: "route_operator_lookup",
  apiService: "operator-lookup",
  routingMode: "PRIMARY",
  primaryProvider: "way2api",
  fallbackProviders: ["datayuge"],
  autoFailoverEnabled: false,
  maxFailoverAttempts: 1,
  allowFailoverOnlyUncharged: true,
};

describe("Smart API Routing Engine", () => {
  it("routes strictly to primary provider when autoFailoverEnabled is false", () => {
    const ordered = selectOrderedProviders([way2api, datayuge], baseRule);
    expect(ordered.map((p) => p.providerName)).toEqual(["way2api"]);
  });

  it("selects LOWEST_COST provider first", () => {
    const ordered = selectOrderedProviders([way2api, datayuge], {
      ...baseRule,
      routingMode: "LOWEST_COST",
    });
    expect(ordered[0].providerName).toBe("datayuge");
  });

  it("selects FASTEST_RESPONSE provider first", () => {
    const ordered = selectOrderedProviders([way2api, datayuge], {
      ...baseRule,
      routingMode: "FASTEST_RESPONSE",
    });
    expect(ordered[0].providerName).toBe("datayuge");
  });

  it("selects HIGHEST_RELIABILITY provider first", () => {
    const ordered = selectOrderedProviders([way2api, datayuge], {
      ...baseRule,
      routingMode: "HIGHEST_RELIABILITY",
    });
    expect(ordered[0].providerName).toBe("datayuge");
  });

  it("skips providers with open circuit breaker or invalid credentials", () => {
    const ordered = selectOrderedProviders(
      [
        { ...way2api, circuitOpen: true },
        datayuge,
      ],
      { ...baseRule, routingMode: "AUTO_FAILOVER", autoFailoverEnabled: true }
    );
    expect(ordered.map((p) => p.providerName)).toEqual(["datayuge"]);
  });

  it("includes fallback provider in AUTO_FAILOVER mode", () => {
    const ordered = selectOrderedProviders([way2api, datayuge], {
      ...baseRule,
      routingMode: "AUTO_FAILOVER",
      autoFailoverEnabled: true,
    });
    expect(ordered.map((p) => p.providerName)).toEqual(["way2api", "datayuge"]);
  });
});

describe("Safe Automatic Failover Gatekeeper", () => {
  it("allows failover on confirmed UNCHARGED 429 rate limit", () => {
    const res = canFailoverSafely({
      billingStatus: "UNCHARGED",
      errorCode: "RATE_LIMIT_EXCEEDED",
      providerCharged: false,
      autoFailoverEnabled: true,
      allowFailoverOnlyUncharged: true,
    });
    expect(res.allowed).toBe(true);
  });

  it("BLOCKS failover when primary request was CHARGED", () => {
    const res = canFailoverSafely({
      billingStatus: "CHARGED",
      errorCode: "VERIFICATION_FAILED",
      providerCharged: true,
      autoFailoverEnabled: true,
      allowFailoverOnlyUncharged: true,
    });
    expect(res.allowed).toBe(false);
  });

  it("BLOCKS failover on ambiguous REQUEST_TIMEOUT / CHARGE_UNKNOWN", () => {
    const res = canFailoverSafely({
      billingStatus: "CHARGE_UNKNOWN",
      errorCode: "REQUEST_TIMEOUT",
      providerCharged: null,
      autoFailoverEnabled: true,
      allowFailoverOnlyUncharged: true,
    });
    expect(res.allowed).toBe(false);
  });

  it("BLOCKS failover when disabled", () => {
    const res = canFailoverSafely({
      billingStatus: "UNCHARGED",
      errorCode: "PROVIDER_UNAVAILABLE",
      providerCharged: false,
      autoFailoverEnabled: false,
      allowFailoverOnlyUncharged: true,
    });
    expect(res.allowed).toBe(false);
  });
});

describe("Provider Health Status Derivation", () => {
  it("reports INVALID_CREDENTIALS on 401/INVALID_API_KEY", () => {
    expect(
      deriveProviderHealthStatus({
        isEnabled: true,
        hasApiKey: true,
        demoMode: false,
        lastErrorCode: "INVALID_API_KEY",
        lastHealthStatus: "CONNECTED",
        circuitOpen: false,
        successRatePct: 0,
        totalRecentRequests: 1,
        balancePaise: null,
        lowBalanceThresholdPaise: null,
      })
    ).toBe("INVALID_CREDENTIALS");
  });

  it("reports LOW_BALANCE when manual balance drops below threshold", () => {
    expect(
      deriveProviderHealthStatus({
        isEnabled: true,
        hasApiKey: true,
        demoMode: false,
        lastErrorCode: null,
        lastHealthStatus: "CONNECTED",
        circuitOpen: false,
        successRatePct: 100,
        totalRecentRequests: 10,
        balancePaise: 500,
        lowBalanceThresholdPaise: 1000,
      })
    ).toBe("LOW_BALANCE");
  });

  it("reports INSUFFICIENT_BALANCE on confirmed 402", () => {
    expect(
      deriveProviderHealthStatus({
        isEnabled: true,
        hasApiKey: true,
        demoMode: false,
        lastErrorCode: "PROVIDER_INSUFFICIENT_BALANCE",
        lastHealthStatus: "CONNECTED",
        circuitOpen: false,
        successRatePct: 50,
        totalRecentRequests: 2,
        balancePaise: null,
        lowBalanceThresholdPaise: null,
      })
    ).toBe("INSUFFICIENT_BALANCE");
  });

  it("reports TEMPORARILY_UNAVAILABLE when circuit breaker is open", () => {
    expect(
      deriveProviderHealthStatus({
        isEnabled: true,
        hasApiKey: true,
        demoMode: false,
        lastErrorCode: "PROVIDER_UNAVAILABLE",
        lastHealthStatus: "CONNECTED",
        circuitOpen: true,
        successRatePct: 0,
        totalRecentRequests: 5,
        balancePaise: null,
        lowBalanceThresholdPaise: null,
      })
    ).toBe("TEMPORARILY_UNAVAILABLE");
  });
});
