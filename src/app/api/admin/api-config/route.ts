import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, nowIso, writeAuditLog } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { validateDatayugeBaseUrl } from "@/lib/datayuge";
import { validateWay2ApiBaseUrl } from "@/lib/way2api";
import { validateNumverifyBaseUrl } from "@/lib/numverify";
import { getActiveProviderName } from "@/lib/verification-service";
import { PERMISSIONS } from "@/lib/rbac";

const updateSchema = z.object({
  providerName: z.enum(["datayuge", "way2api", "numverify", "libphonenumber"]).default("datayuge"),
  apiVersion: z.enum(["V1", "V4"]).default("V4"),
  baseUrl: z.string().url("Enter a valid HTTPS URL"),
  apiPath: z.string().max(255).optional().nullable(),
  apiKey: z.string().max(512).optional().nullable(),
  httpMethod: z.enum(["GET", "POST"]).default("GET"),
  timeoutMs: z.number().int().min(3000).max(60000),
  maxConcurrency: z.number().int().min(1).max(20),
  rateLimitPerMinute: z.number().int().min(1).max(5000),
  maxDailyRequests: z.number().int().min(1).max(1000000),
  maxMonthlyRequests: z.number().int().min(1).max(10000000),
  retryLimit: z.number().int().min(0).max(10000),
  cacheDurationHours: z.number().int().min(0).max(8760),
  estimatedCostPerReq: z.number().min(0).max(1000).optional(),
  isEnabled: z.boolean(),
  demoMode: z.boolean(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const activeProvider = getActiveProviderName();
  const activeJobsCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM verification_jobs WHERE status IN ('PROCESSING', 'QUEUED')")
      .get() as { c: number }
  ).c;

  const rows = db.prepare("SELECT * FROM provider_configurations ORDER BY api_type DESC, provider_name ASC").all() as Record<
    string,
    unknown
  >[];

  // Never expose raw encrypted secret or API key
  const sanitized = rows.map((r) => {
    const pName = String(r.provider_name);
    const envFallbackKey =
      pName === "way2api"
        ? (process.env.WAY2API_API_KEY || "").trim()
        : pName === "numverify"
          ? (process.env.NUMVERIFY_API_KEY || "").trim()
          : pName === "datayuge"
            ? (process.env.DATAYUGE_API_KEY || "").trim()
            : "";
    const hasDbKey = Boolean(r.api_key_encrypted);
    const hasApiKey = hasDbKey || Boolean(envFallbackKey);
    const masked = r.api_key_last4
      ? `••••••••••••${String(r.api_key_last4)}`
      : envFallbackKey
        ? `••••••••••••${envFallbackKey.slice(-4)} (ENV)`
        : "Not Configured";

    return {
      id: r.id,
      providerName: r.provider_name,
      apiType: r.api_type,
      apiVersion: r.api_version,
      baseUrl: r.base_url,
      apiPath: r.api_path || "",
      hasApiKey,
      apiKeyMasked: masked,
    httpMethod: r.http_method,
    timeoutMs: r.timeout_ms,
    maxConcurrency: r.max_concurrency,
    rateLimitPerMinute: r.rate_limit_per_minute,
    maxDailyRequests: r.max_daily_requests,
    maxMonthlyRequests: r.max_monthly_requests,
    retryLimit: r.retry_limit,
    cacheDurationHours: r.cache_duration_hours,
    estimatedCostPerReq: r.estimated_cost_per_req,
    currency: r.currency,
    isEnabled: Boolean(r.is_enabled),
    demoMode: Boolean(r.demo_mode),
    isActive: r.provider_name === activeProvider,
    lastHealthStatus: r.last_health_status,
    lastHealthMessage: r.last_health_message,
    lastHealthCheckAt: r.last_health_check_at,
    updatedAt: r.updated_at,
  };
  });

  return NextResponse.json({
    activeProvider,
    activeJobsCount,
    configs: sanitized,
  });
}

export async function PUT(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid configuration values" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = getDb();
  const currentActive = getActiveProviderName();
  const switchingProvider = currentActive !== d.providerName;

  // Prevent switching provider while a verification job is actively running or queued
  if (switchingProvider) {
    const runningCount = (
      db
        .prepare("SELECT COUNT(*) as c FROM verification_jobs WHERE status IN ('PROCESSING', 'QUEUED')")
        .get() as { c: number }
    ).c;
    if (runningCount > 0) {
      return NextResponse.json(
        {
          error: `Cannot switch active provider while ${runningCount} verification job(s) are running or queued. Wait for completion or cancel active jobs first.`,
        },
        { status: 409 }
      );
    }
  }

  const hostCheck =
    d.providerName === "way2api"
      ? validateWay2ApiBaseUrl(d.baseUrl)
      : d.providerName === "numverify"
        ? validateNumverifyBaseUrl(d.baseUrl)
        : d.providerName === "libphonenumber"
          ? { valid: true }
          : validateDatayugeBaseUrl(d.baseUrl);
  if (!hostCheck.valid) {
    return NextResponse.json({ error: hostCheck.error }, { status: 400 });
  }

  const existing = db
    .prepare("SELECT api_key_encrypted, api_key_last4 FROM provider_configurations WHERE provider_name = ?")
    .get(d.providerName) as { api_key_encrypted: string | null; api_key_last4: string | null } | undefined;

  let encryptedKey = existing?.api_key_encrypted || null;
  let last4 = existing?.api_key_last4 || null;
  let keyRotated = false;

  if (d.apiKey && d.apiKey.trim().length > 0) {
    encryptedKey = encryptSecret(d.apiKey.trim());
    last4 = d.apiKey.trim().slice(-4);
    keyRotated = true;
  }

  const ts = nowIso();
  const normalizedPath =
    d.providerName === "way2api"
      ? (d.apiPath?.trim() || "/api/v1/operator-circle/check")
      : d.providerName === "numverify"
        ? (d.apiPath?.trim() || "/validate")
        : d.providerName === "libphonenumber"
          ? "/validate"
          : d.apiPath
            ? d.apiPath.trim()
            : null;
  const normalizedMethod =
    d.providerName === "way2api"
      ? "POST"
      : d.providerName === "numverify" || d.providerName === "libphonenumber"
        ? "GET"
        : d.httpMethod;
  const normalizedVersion =
    d.providerName === "way2api" || d.providerName === "numverify" || d.providerName === "libphonenumber"
      ? "V1"
      : d.apiVersion;

  const hasRequiredCreds =
    d.providerName === "libphonenumber"
      ? true
      : d.providerName === "way2api" || d.providerName === "numverify"
        ? Boolean(encryptedKey)
        : Boolean(encryptedKey && normalizedPath);

  const healthStatus = d.demoMode
    ? "DEMO_MODE"
    : d.isEnabled && hasRequiredCreds
      ? "CONFIGURED"
      : "NOT_CONFIGURED";
  const label =
    d.providerName === "way2api"
      ? "Way2API"
      : d.providerName === "numverify"
        ? "Numverify"
        : d.providerName === "libphonenumber"
          ? "Google libphonenumber (Offline)"
          : "Datayuge";
  const healthMessage = d.demoMode
    ? `${label} running in Demo Mode. Live API requests are paused.`
    : d.isEnabled && hasRequiredCreds
      ? `Live credentials saved for ${label}. Run Connection Test to verify access.`
      : d.providerName === "numverify"
        ? "Enter your Numverify access_key / APILayer apikey and enable Live Mode."
        : d.providerName === "way2api"
          ? "Enter your Way2API Bearer API key and enable Live Mode."
          : "Complete Datayuge API Key and Account-Specific Path to enable Live Mode.";

  db.exec("BEGIN TRANSACTION;");
  try {
    // Save selected provider configuration independently
    db.prepare(`
      UPDATE provider_configurations
      SET api_version = ?, base_url = ?, api_path = ?, api_key_encrypted = ?, api_key_last4 = ?,
          http_method = ?, timeout_ms = ?, max_concurrency = ?, rate_limit_per_minute = ?,
          max_daily_requests = ?, max_monthly_requests = ?, retry_limit = ?, cache_duration_hours = ?,
          estimated_cost_per_req = ?, is_enabled = ?, demo_mode = ?,
          last_health_status = ?, last_health_message = ?, updated_by_user_id = ?, updated_at = ?
      WHERE provider_name = ?
    `).run(
      normalizedVersion,
      d.baseUrl.replace(/\/+$/, ""),
      normalizedPath,
      encryptedKey,
      last4,
      normalizedMethod,
      d.timeoutMs,
      d.maxConcurrency,
      d.rateLimitPerMinute,
      d.maxDailyRequests,
      d.maxMonthlyRequests,
      d.retryLimit,
      d.cacheDurationHours,
      d.estimatedCostPerReq ?? 0,
      d.isEnabled ? 1 : 0,
      d.demoMode ? 1 : 0,
      healthStatus,
      healthMessage,
      auth.user.id,
      ts,
      d.providerName
    );

    // Deactivate all other operator providers' active flag while preserving ALL their saved settings & credentials
    db.prepare(`
      UPDATE provider_configurations
      SET is_enabled = 0, updated_at = ?
      WHERE provider_name != ? AND provider_name IN ('datayuge', 'way2api', 'numverify', 'libphonenumber')
    `).run(ts, d.providerName);

    // Persist single active provider selection permanently
    db.prepare(`
      INSERT INTO application_settings (id, key, value_json, category, description, updated_at)
      VALUES ('set_active_provider', 'active_operator_provider', ?, 'PROVIDER', 'Single active operator lookup provider (datayuge or way2api)', ?)
      ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
    `).run(JSON.stringify(d.providerName), ts);

    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: switchingProvider
      ? "API_PROVIDER_SWITCHED"
      : keyRotated
        ? "API_CREDENTIALS_ROTATED"
        : "API_CONFIG_UPDATED",
    resourceType: "PROVIDER_CONFIG",
    resourceId: d.providerName,
    details: {
      providerName: d.providerName,
      previousProvider: currentActive,
      apiVersion: normalizedVersion,
      demoMode: d.demoMode,
      isEnabled: d.isEnabled,
      keyRotated,
    },
  });

  createNotification({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    type: "INFO",
    category: "API_CONFIG",
    title: switchingProvider ? "Active Provider Switched" : "API Configuration Updated",
    message: `${d.providerName === "way2api" ? "Way2API" : `Datayuge ${normalizedVersion}`} is now the active operator provider (${d.demoMode ? "Demo Mode" : "Live Mode"}).`,
    linkUrl: "/admin/api-config",
  });

  return NextResponse.json({
    ok: true,
    activeProvider: d.providerName,
    healthStatus,
    healthMessage,
    apiKeyMasked: last4 ? `••••••••••••${last4}` : "Not Configured",
  });
}
