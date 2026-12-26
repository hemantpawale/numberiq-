import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { encryptSecret } from "@/lib/crypto";
import { PERMISSIONS } from "@/lib/rbac";
import {
  deriveProviderHealthStatus,
  getProviderHealthSnapshot,
} from "@/lib/routing-engine";

const createProviderSchema = z.object({
  providerName: z
    .string()
    .min(2)
    .max(40)
    .regex(/^[a-z0-9-]+$/, "Use lowercase letters, numbers, and hyphens only"),
  displayName: z.string().min(2).max(80),
  baseUrl: z.string().url().refine((u) => u.startsWith("https://"), "Must use HTTPS"),
  apiPath: z.string().min(1).max(255),
  httpMethod: z.enum(["GET", "POST"]).default("POST"),
  authType: z.enum(["BEARER", "API_KEY_HEADER", "API_KEY_QUERY", "BASIC"]).default("BEARER"),
  apiKey: z.string().max(512).optional(),
  priority: z.number().int().min(1).max(100).default(10),
  rateLimitPerMinute: z.number().int().min(1).max(10000).default(60),
  timeoutMs: z.number().int().min(3000).max(60000).default(30000),
  docsUrl: z.string().url().optional().or(z.literal("")),
  supportedServices: z.array(z.string()).default(["operator-lookup"]),
});

const patchProviderSchema = z.object({
  providerName: z.string().min(1),
  priority: z.number().int().min(1).max(100).optional(),
  isEnabled: z.boolean().optional(),
  docsUrl: z.string().max(300).optional(),
  apiKey: z.string().max(512).optional(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const configs = db
    .prepare("SELECT * FROM provider_configurations ORDER BY api_type DESC, provider_name ASC")
    .all() as Record<string, unknown>[];
  const metas = db.prepare("SELECT * FROM api_provider_metadata").all() as Record<string, unknown>[];
  const wallets = db.prepare("SELECT * FROM provider_wallet_state").all() as Record<string, unknown>[];
  const billings = db.prepare("SELECT * FROM api_billing_configs").all() as Record<string, unknown>[];

  const metaMap = new Map(metas.map((m) => [String(m.provider_name), m]));
  const walletMap = new Map(wallets.map((w) => [String(w.provider_name), w]));
  const billingMap = new Map(billings.map((b) => [String(b.provider_name), b]));

  const providers = configs.map((c) => {
    const pName = String(c.provider_name);
    const meta = metaMap.get(pName);
    const wallet = walletMap.get(pName);
    const billing = billingMap.get(pName);
    const health = getProviderHealthSnapshot(pName);

    const envKey =
      pName === "way2api"
        ? (process.env.WAY2API_API_KEY || "").trim()
        : pName === "datayuge"
          ? (process.env.DATAYUGE_API_KEY || "").trim()
          : "";
    const hasApiKey = Boolean(c.api_key_encrypted) || Boolean(envKey);
    const maskedKey = c.api_key_last4
      ? `••••••••••••${String(c.api_key_last4)}`
      : envKey
        ? `••••••••••••${envKey.slice(-4)} (ENV)`
        : "Not Configured";

    let supportedServices: string[] = ["operator-lookup"];
    if (meta?.supported_services_json) {
      try {
        supportedServices = JSON.parse(String(meta.supported_services_json));
      } catch {
        supportedServices = ["operator-lookup"];
      }
    }

    const status = deriveProviderHealthStatus({
      isEnabled: Boolean(c.is_enabled),
      hasApiKey,
      demoMode: Boolean(c.demo_mode),
      lastErrorCode: health.lastErrorCode,
      lastHealthStatus: (c.last_health_status as string) || null,
      circuitOpen: health.circuitOpen,
      successRatePct: health.successRatePct,
      totalRecentRequests: health.totalRecentRequests,
      balancePaise: wallet?.balance_paise === null || wallet?.balance_paise === undefined ? null : Number(wallet.balance_paise),
      lowBalanceThresholdPaise:
        wallet?.low_balance_threshold_paise === null || wallet?.low_balance_threshold_paise === undefined
          ? null
          : Number(wallet.low_balance_threshold_paise),
    });

    return {
      providerName: pName,
      displayName: String(meta?.display_name || pName),
      apiType: String(c.api_type),
      apiVersion: String(c.api_version),
      baseUrl: String(c.base_url),
      apiPath: String(c.api_path || ""),
      httpMethod: String(c.http_method),
      authType: String(meta?.auth_type || (pName === "way2api" ? "BEARER" : "API_KEY_QUERY")),
      hasApiKey,
      apiKeyMasked: maskedKey,
      isEnabled: Boolean(c.is_enabled),
      demoMode: Boolean(c.demo_mode),
      isCustom: Boolean(meta?.is_custom),
      priority: Number(meta?.priority ?? 10),
      docsUrl: String(meta?.docs_url || ""),
      supportedServices,
      rateLimitPerMinute: Number(c.rate_limit_per_minute || 60),
      timeoutMs: Number(c.timeout_ms || 30000),
      healthStatus: status,
      circuitOpen: health.circuitOpen,
      avgResponseMs: health.avgResponseMs,
      successRatePct: health.successRatePct,
      totalRecentRequests: health.totalRecentRequests,
      unitCostPaise:
        billing?.provider_unit_cost_paise === null || billing?.provider_unit_cost_paise === undefined
          ? null
          : Number(billing.provider_unit_cost_paise),
      balancePaise:
        wallet?.balance_paise === null || wallet?.balance_paise === undefined
          ? null
          : Number(wallet.balance_paise),
      balanceSource: String(wallet?.balance_source || "UNAVAILABLE"),
      updatedAt: String(c.updated_at),
    };
  });

  providers.sort((a, b) => a.priority - b.priority);
  return NextResponse.json({ providers });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = createProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid provider payload" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM provider_configurations WHERE provider_name = ?")
    .get(d.providerName);
  if (existing) {
    return NextResponse.json(
      { error: `Provider "${d.providerName}" already exists.` },
      { status: 409 }
    );
  }

  const ts = nowIso();
  const encKey = d.apiKey?.trim() ? encryptSecret(d.apiKey.trim()) : null;
  const last4 = d.apiKey?.trim() ? d.apiKey.trim().slice(-4) : null;

  db.exec("BEGIN TRANSACTION;");
  try {
    db.prepare(`
      INSERT INTO provider_configurations (
        id, provider_name, api_type, api_version, base_url, api_path,
        api_key_encrypted, api_key_last4, http_method, timeout_ms, max_concurrency,
        rate_limit_per_minute, max_daily_requests, max_monthly_requests, retry_limit,
        cache_duration_hours, estimated_cost_per_req, currency, is_enabled, demo_mode,
        last_health_status, last_health_message, updated_by_user_id, created_at, updated_at
      ) VALUES (?, ?, 'OPERATOR_LOOKUP', 'V1', ?, ?, ?, ?, ?, ?, 2, ?, 10000, 300000, 3, 168, 0, 'INR', 0, 1, 'NOT_CONFIGURED', 'Custom provider added. Configure adapter & test connection before enabling.', ?, ?, ?)
    `).run(
      newId("cfg"),
      d.providerName,
      d.baseUrl.replace(/\/+$/, ""),
      d.apiPath.startsWith("/") ? d.apiPath : `/${d.apiPath}`,
      encKey,
      last4,
      d.httpMethod,
      d.timeoutMs,
      d.rateLimitPerMinute,
      auth.user.id,
      ts,
      ts
    );

    db.prepare(`
      INSERT INTO api_provider_metadata (
        id, provider_name, display_name, auth_type, supported_services_json, priority, docs_url, is_custom, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      newId("pmeta"),
      d.providerName,
      d.displayName,
      d.authType,
      JSON.stringify(d.supportedServices),
      d.priority,
      d.docsUrl || null,
      ts
    );

    db.prepare(`
      INSERT OR IGNORE INTO provider_wallet_state (
        id, provider_name, balance_paise, currency, balance_source, trial_status, last_sync_status, last_sync_message, updated_at
      ) VALUES (?, ?, NULL, 'INR', 'UNAVAILABLE', 'UNKNOWN', 'UNAVAILABLE', 'Custom provider wallet not connected.', ?)
    `).run(newId("wallet"), d.providerName, ts);

    db.exec("COMMIT;");
  } catch (err) {
    db.exec("ROLLBACK;");
    throw err;
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "API_PROVIDER_CREATED",
    resourceType: "PROVIDER_CONFIG",
    resourceId: d.providerName,
    details: { displayName: d.displayName, authType: d.authType, priority: d.priority },
  });

  return NextResponse.json({ ok: true, providerName: d.providerName }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = patchProviderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = getDb();
  const ts = nowIso();

  if (d.priority !== undefined || d.docsUrl !== undefined) {
    db.prepare(`
      UPDATE api_provider_metadata
      SET priority = COALESCE(?, priority),
          docs_url = COALESCE(?, docs_url),
          updated_at = ?
      WHERE provider_name = ?
    `).run(d.priority ?? null, d.docsUrl ?? null, ts, d.providerName);
  }

  if (d.isEnabled !== undefined) {
    db.prepare("UPDATE provider_configurations SET is_enabled = ?, updated_at = ? WHERE provider_name = ?").run(
      d.isEnabled ? 1 : 0,
      ts,
      d.providerName
    );
  }

  if (d.apiKey && d.apiKey.trim()) {
    db.prepare(
      "UPDATE provider_configurations SET api_key_encrypted = ?, api_key_last4 = ?, updated_at = ? WHERE provider_name = ?"
    ).run(encryptSecret(d.apiKey.trim()), d.apiKey.trim().slice(-4), ts, d.providerName);
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "API_PROVIDER_UPDATED",
    resourceType: "PROVIDER_CONFIG",
    resourceId: d.providerName,
    details: { priority: d.priority, isEnabled: d.isEnabled, keyRotated: Boolean(d.apiKey?.trim()) },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const providerName = url.searchParams.get("providerName") || "";
  if (!providerName || ["way2api", "datayuge", "datayuge-hlr"].includes(providerName)) {
    return NextResponse.json(
      { error: "Built-in providers cannot be deleted. You can disable them instead." },
      { status: 400 }
    );
  }

  const db = getDb();
  const usageCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM api_transaction_ledger WHERE provider_name = ?")
      .get(providerName) as { c: number }
  ).c;
  if (usageCount > 0) {
    return NextResponse.json(
      { error: "Cannot delete provider with existing transaction history. Disable it instead." },
      { status: 409 }
    );
  }

  db.prepare("DELETE FROM api_provider_metadata WHERE provider_name = ? AND is_custom = 1").run(providerName);
  db.prepare("DELETE FROM provider_wallet_state WHERE provider_name = ?").run(providerName);
  db.prepare("DELETE FROM provider_configurations WHERE provider_name = ?").run(providerName);

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "API_PROVIDER_DELETED",
    resourceType: "PROVIDER_CONFIG",
    resourceId: providerName,
  });

  return NextResponse.json({ ok: true });
}
