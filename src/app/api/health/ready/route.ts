import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getActiveDatayugeConfig } from "@/lib/verification-service";
import { getProviderCircuitStatus, getInFlightCount } from "@/lib/resilience";
import { getEndpointBillingConfig } from "@/lib/billing-service";

/**
 * Render / Load Balancer Readiness Probe
 * Confirms database connectivity, active provider configuration, circuit breaker, and storage posture.
 */
export async function GET() {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    const cfg = getActiveDatayugeConfig();
    const circuit = getProviderCircuitStatus(cfg.providerName);
    const billingCfg = getEndpointBillingConfig(cfg.providerName);
    const persistentDbConfigured = Boolean(process.env.DATABASE_URL || process.env.SQLITE_DB_PATH);

    return NextResponse.json({
      status: "ready",
      service: "numberiq",
      timestamp: new Date().toISOString(),
      database: "connected",
      persistenceWarning: persistentDbConfigured
        ? null
        : "Using local SQLite file (data/numberiq.db). Attach a persistent disk or PostgreSQL DATABASE_URL on ephemeral hosts like Render Free.",
      provider: {
        name: cfg.providerName,
        mode: cfg.demoMode ? "DEMO" : "LIVE",
        enabled: cfg.isEnabled,
        hasApiKey: Boolean(cfg.apiKey),
        paused: Boolean(billingCfg?.isPaused),
        circuitOpen: circuit.isOpen,
        consecutiveFailures: circuit.consecutiveFailures,
      },
      inFlightRequests: getInFlightCount(),
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "not_ready",
        database: "disconnected",
        error: err instanceof Error ? err.message : "Readiness check failed",
      },
      { status: 503 }
    );
  }
}
