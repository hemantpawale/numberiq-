import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getActiveDatayugeConfig } from "@/lib/verification-service";
import { getCircuitBreakerStatus } from "@/lib/datayuge";

export async function GET() {
  try {
    const db = getDb();
    db.prepare("SELECT 1").get();
    const cfg = getActiveDatayugeConfig();
    const cb = getCircuitBreakerStatus();

    return NextResponse.json({
      status: "ok",
      service: "numberiq",
      timestamp: new Date().toISOString(),
      database: "connected",
      provider: {
        name: cfg.providerName,
        mode: cfg.demoMode ? "DEMO" : "LIVE",
        enabled: cfg.isEnabled,
        version: cfg.apiVersion,
        circuitOpen: cb.isOpen,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        database: "disconnected",
        error: err instanceof Error ? err.message : "Health check failed",
      },
      { status: 503 }
    );
  }
}
