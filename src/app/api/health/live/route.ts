import { NextResponse } from "next/server";

/**
 * Kubernetes / Render Liveness Probe
 * Confirms the Node.js HTTP server process is alive and responsive.
 */
export async function GET() {
  return NextResponse.json({
    status: "alive",
    service: "numberiq",
    uptimeSec: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    timestamp: new Date().toISOString(),
  });
}
