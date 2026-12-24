import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, nowIso, writeAuditLog } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { validateDatayugeBaseUrl } from "@/lib/datayuge";
import { PERMISSIONS } from "@/lib/rbac";

const updateSchema = z.object({
  apiVersion: z.enum(["V1", "V4"]),
  baseUrl: z.string().url("Enter a valid HTTPS URL"),
  apiPath: z.string().max(255).optional().nullable(),
  apiKey: z.string().max(255).optional().nullable(),
  httpMethod: z.enum(["GET", "POST"]).default("GET"),
  timeoutMs: z.number().int().min(3000).max(60000),
  maxConcurrency: z.number().int().min(1).max(20),
  rateLimitPerMinute: z.number().int().min(1).max(5000),
  maxDailyRequests: z.number().int().min(1).max(1000000),
  maxMonthlyRequests: z.number().int().min(1).max(10000000),
  retryLimit: z.number().int().min(0).max(10),
  cacheDurationHours: z.number().int().min(0).max(8760),
  estimatedCostPerReq: z.number().min(0).max(1000).optional(),
  isEnabled: z.boolean(),
  demoMode: z.boolean(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db.prepare("SELECT * FROM provider_configurations ORDER BY api_type DESC").all() as Record<
    string,
    unknown
  >[];

  // Never expose raw encrypted secret or API key
  const sanitized = rows.map((r) => ({
    id: r.id,
    providerName: r.provider_name,
    apiType: r.api_type,
    apiVersion: r.api_version,
    baseUrl: r.base_url,
    apiPath: r.api_path || "",
    hasApiKey: Boolean(r.api_key_encrypted),
    apiKeyMasked: r.api_key_last4 ? `••••••••••••${String(r.api_key_last4)}` : "Not Configured",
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
    lastHealthStatus: r.last_health_status,
    lastHealthMessage: r.last_health_message,
    lastHealthCheckAt: r.last_health_check_at,
    updatedAt: r.updated_at,
  }));

  return NextResponse.json({ configs: sanitized });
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
  const hostCheck = validateDatayugeBaseUrl(d.baseUrl);
  if (!hostCheck.valid) {
    return NextResponse.json({ error: hostCheck.error }, { status: 400 });
  }

  const db = getDb();
  const existing = db
    .prepare("SELECT api_key_encrypted, api_key_last4 FROM provider_configurations WHERE provider_name = 'datayuge'")
    .get() as { api_key_encrypted: string | null; api_key_last4: string | null } | undefined;

  let encryptedKey = existing?.api_key_encrypted || null;
  let last4 = existing?.api_key_last4 || null;
  let keyRotated = false;

  if (d.apiKey && d.apiKey.trim().length > 0) {
    encryptedKey = encryptSecret(d.apiKey.trim());
    last4 = d.apiKey.trim().slice(-4);
    keyRotated = true;
  }

  const ts = nowIso();
  const healthStatus = d.demoMode
    ? "DEMO_MODE"
    : d.isEnabled && encryptedKey && d.apiPath
      ? "CONFIGURED"
      : "NOT_CONFIGURED";
  const healthMessage = d.demoMode
    ? "Running in Demo Mode. Live API requests are paused."
    : d.isEnabled && encryptedKey && d.apiPath
      ? "Live credentials saved. Run Connection Test to verify provider access."
      : "Complete API Key and Account-Specific Path to enable Live Mode.";

  db.prepare(`
    UPDATE provider_configurations
    SET api_version = ?, base_url = ?, api_path = ?, api_key_encrypted = ?, api_key_last4 = ?,
        http_method = ?, timeout_ms = ?, max_concurrency = ?, rate_limit_per_minute = ?,
        max_daily_requests = ?, max_monthly_requests = ?, retry_limit = ?, cache_duration_hours = ?,
        estimated_cost_per_req = ?, is_enabled = ?, demo_mode = ?,
        last_health_status = ?, last_health_message = ?, updated_by_user_id = ?, updated_at = ?
    WHERE provider_name = 'datayuge'
  `).run(
    d.apiVersion,
    d.baseUrl.replace(/\/+$/, ""),
    d.apiPath ? d.apiPath.trim() : null,
    encryptedKey,
    last4,
    d.httpMethod,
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
    ts
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: keyRotated ? "API_CREDENTIALS_ROTATED" : "API_CONFIG_UPDATED",
    resourceType: "PROVIDER_CONFIG",
    resourceId: "datayuge",
    details: {
      apiVersion: d.apiVersion,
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
    title: "API Configuration Updated",
    message: `Datayuge ${d.apiVersion} updated (${d.demoMode ? "Demo Mode" : "Live Mode"}).`,
    linkUrl: "/admin/api-config",
  });

  return NextResponse.json({
    ok: true,
    healthStatus,
    healthMessage,
    apiKeyMasked: last4 ? `••••••••••••${last4}` : "Not Configured",
  });
}
