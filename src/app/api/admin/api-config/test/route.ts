import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { normalizeIndianMobile } from "@/lib/phone";
import { executeOperatorLookup } from "@/lib/datayuge";
import { executeWay2ApiLookup } from "@/lib/way2api";
import { executeNumverifyLookup } from "@/lib/numverify";
import { executeOfflineValidationLookup } from "@/lib/libphonenumber-adapter";
import {
  getActiveProviderName,
  getProviderConfigByName,
  type ActiveProviderId,
} from "@/lib/verification-service";
import { PERMISSIONS } from "@/lib/rbac";

const testSchema = z.object({
  testNumber: z.string().min(10, "Enter a valid 10-digit authorized test number"),
  providerName: z.enum(["datayuge", "way2api", "numverify", "libphonenumber"]).optional(),
});

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = testSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid test number" },
      { status: 400 }
    );
  }

  const norm = normalizeIndianMobile(parsed.data.testNumber);
  if (!norm.isValid || !norm.normalized) {
    return NextResponse.json(
      { error: norm.error || "Invalid Indian mobile number" },
      { status: 400 }
    );
  }

  const targetProvider: ActiveProviderId = parsed.data.providerName || getActiveProviderName();
  const cfg = getProviderConfigByName(targetProvider);

  const db = getDb();
  const ts = nowIso();

  if (targetProvider === "numverify") {
    const result = await executeNumverifyLookup(norm.normalized, {
      providerName: "numverify",
      baseUrl: cfg.baseUrl || "https://apilayer.net/api",
      apiPath: cfg.apiPath || "/validate",
      apiKey: cfg.apiKey,
      accountType: (cfg.baseUrl || "").toLowerCase().includes("api.apilayer.com")
        ? "APILAYER_MARKETPLACE"
        : "DIRECT",
      countryCode: "IN",
      timeoutMs: cfg.timeoutMs,
      maxConcurrency: cfg.maxConcurrency,
      rateLimitPerMinute: cfg.rateLimitPerMinute,
      retryLimit: cfg.retryLimit,
      demoMode: cfg.demoMode,
      isEnabled: cfg.isEnabled,
    });

    const status = result.success
      ? result.lookupMode === "DEMO"
        ? "DEMO_MODE"
        : "CONNECTED"
      : "ERROR";
    const message = result.success
      ? result.lookupMode === "DEMO"
        ? `Numverify Demo Mode check succeeded (${result.normalizedOperator} · ${result.numberType}). Uncheck Demo Mode with a valid NUMVERIFY_API_KEY for live lookup.`
        : `Live Numverify connection verified (carrier: ${result.rawOperator || "Not Provided"}, line_type: ${result.numberType}) in ${result.durationMs}ms.`
      : result.adminMessage || result.errorMessage || "Numverify connection test failed";

    db.prepare(`
      UPDATE provider_configurations
      SET last_health_status = ?, last_health_message = ?, last_health_check_at = ?, updated_at = ?
      WHERE provider_name = 'numverify'
    `).run(status, message, ts, ts);

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "API_CONNECTION_TEST",
      resourceType: "PROVIDER_CONFIG",
      resourceId: "numverify",
      details: { status, mode: result.lookupMode, durationMs: result.durationMs, errorCode: result.errorCode },
    });

    return NextResponse.json({
      ok: result.success,
      providerName: "numverify",
      status,
      message,
      mode: result.lookupMode,
      durationMs: result.durationMs,
      operator: result.normalizedOperator,
      circle: result.telecomCircle,
      numberType: result.numberType,
      errorCode: result.errorCode,
      numverifyFields: result.numverifyFields || null,
    });
  }

  if (targetProvider === "libphonenumber") {
    const result = executeOfflineValidationLookup(norm.normalized);
    return NextResponse.json({
      ok: result.success,
      providerName: "libphonenumber",
      status: result.success ? "CONNECTED" : "ERROR",
      message: result.success
        ? "Offline Indian mobile format validation succeeded (no external API called)."
        : result.errorMessage,
      mode: "LIVE",
      durationMs: result.durationMs,
      operator: result.normalizedOperator,
      circle: result.telecomCircle,
      numberType: result.numberType,
      errorCode: result.errorCode,
    });
  }

  if (targetProvider === "way2api") {
    const result = await executeWay2ApiLookup(norm.normalized, {
      providerName: "way2api",
      baseUrl: cfg.baseUrl,
      apiPath: cfg.apiPath || "/api/v1/operator-circle/check",
      apiKey: cfg.apiKey,
      httpMethod: "POST",
      timeoutMs: cfg.timeoutMs,
      maxConcurrency: cfg.maxConcurrency,
      rateLimitPerMinute: cfg.rateLimitPerMinute,
      retryLimit: cfg.retryLimit,
      demoMode: cfg.demoMode,
      isEnabled: cfg.isEnabled,
    });

    const status = result.success
      ? result.lookupMode === "DEMO"
        ? "DEMO_MODE"
        : "CONNECTED"
      : "ERROR";
    const message = result.success
      ? result.lookupMode === "DEMO"
        ? `Way2API Demo Mode check succeeded (${result.normalizedOperator} · ${result.telecomCircle} · ${result.numberType}). Uncheck Demo Mode with a valid Bearer token for live lookup.`
        : `Live Way2API connection verified (${result.normalizedOperator} · ${result.telecomCircle} · ${result.numberType}) in ${result.durationMs}ms.`
      : result.errorMessage || "Way2API connection test failed";

    db.prepare(`
      UPDATE provider_configurations
      SET last_health_status = ?, last_health_message = ?, last_health_check_at = ?, updated_at = ?
      WHERE provider_name = 'way2api'
    `).run(status, message, ts, ts);

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "API_CONNECTION_TEST",
      resourceType: "PROVIDER_CONFIG",
      resourceId: "way2api",
      details: { status, mode: result.lookupMode, durationMs: result.durationMs, errorCode: result.errorCode, charged: result.charged },
    });

    return NextResponse.json({
      ok: result.success,
      providerName: "way2api",
      status,
      message,
      mode: result.lookupMode,
      durationMs: result.durationMs,
      operator: result.normalizedOperator,
      circle: result.telecomCircle,
      numberType: result.numberType,
      orderId: result.orderId,
      charged: result.charged,
      errorCode: result.errorCode,
    });
  }

  // Datayuge test
  const result = await executeOperatorLookup(norm.normalized, cfg);
  const status = result.success
    ? result.lookupMode === "DEMO"
      ? "DEMO_MODE"
      : "CONNECTED"
    : "ERROR";
  const message = result.success
    ? result.lookupMode === "DEMO"
      ? `Datayuge Demo Mode check succeeded (${result.normalizedOperator} · ${result.telecomCircle}). Uncheck Demo Mode after configuring credentials for a real Datayuge check.`
      : `Live Datayuge connection verified (${result.normalizedOperator} · ${result.telecomCircle}) in ${result.durationMs}ms.`
    : result.errorMessage || "Datayuge connection test failed";

  db.prepare(`
    UPDATE provider_configurations
    SET last_health_status = ?, last_health_message = ?, last_health_check_at = ?, updated_at = ?
    WHERE provider_name = 'datayuge'
  `).run(status, message, ts, ts);

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "API_CONNECTION_TEST",
    resourceType: "PROVIDER_CONFIG",
    resourceId: "datayuge",
    details: { status, mode: result.lookupMode, durationMs: result.durationMs, errorCode: result.errorCode },
  });

  return NextResponse.json({
    ok: result.success,
    providerName: "datayuge",
    status,
    message,
    mode: result.lookupMode,
    durationMs: result.durationMs,
    operator: result.normalizedOperator,
    circle: result.telecomCircle,
    numberType: "Not Available",
    errorCode: result.errorCode,
  });
}
