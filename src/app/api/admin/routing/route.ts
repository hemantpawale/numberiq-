import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";
import { getRoutingRule } from "@/lib/routing-engine";

const routingSchema = z.object({
  apiService: z.string().default("operator-lookup"),
  routingMode: z.enum([
    "PRIMARY",
    "LOWEST_COST",
    "FASTEST_RESPONSE",
    "HIGHEST_RELIABILITY",
    "MANUAL",
    "AUTO_FAILOVER",
  ]),
  primaryProvider: z.string().min(1),
  fallbackProviders: z.array(z.string()).default([]),
  autoFailoverEnabled: z.boolean(),
  maxFailoverAttempts: z.number().int().min(0).max(3).default(1),
  allowFailoverOnlyUncharged: z.boolean().default(true),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rule = getRoutingRule("operator-lookup");
  const failoverEvents = db
    .prepare("SELECT * FROM api_failover_events ORDER BY created_at DESC LIMIT 30")
    .all();

  return NextResponse.json({ rule, failoverEvents });
}

export async function PUT(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = routingSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid routing configuration" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const db = getDb();
  const ts = nowIso();

  db.prepare(`
    INSERT INTO api_routing_rules (
      id, api_service, routing_mode, primary_provider, fallback_providers_json,
      auto_failover_enabled, max_failover_attempts, allow_failover_only_uncharged,
      updated_by_user_id, created_at, updated_at
    ) VALUES ('route_operator_lookup', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(api_service) DO UPDATE SET
      routing_mode = excluded.routing_mode,
      primary_provider = excluded.primary_provider,
      fallback_providers_json = excluded.fallback_providers_json,
      auto_failover_enabled = excluded.auto_failover_enabled,
      max_failover_attempts = excluded.max_failover_attempts,
      allow_failover_only_uncharged = excluded.allow_failover_only_uncharged,
      updated_by_user_id = excluded.updated_by_user_id,
      updated_at = excluded.updated_at
  `).run(
    d.apiService,
    d.routingMode,
    d.primaryProvider,
    JSON.stringify(d.fallbackProviders.filter((p) => p !== d.primaryProvider)),
    d.autoFailoverEnabled ? 1 : 0,
    d.maxFailoverAttempts,
    d.allowFailoverOnlyUncharged ? 1 : 0,
    auth.user.id,
    ts,
    ts
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "SMART_ROUTING_UPDATED",
    resourceType: "API_ROUTING_RULE",
    resourceId: d.apiService,
    details: {
      routingMode: d.routingMode,
      primaryProvider: d.primaryProvider,
      autoFailoverEnabled: d.autoFailoverEnabled,
      allowFailoverOnlyUncharged: d.allowFailoverOnlyUncharged,
    },
  });

  return NextResponse.json({ ok: true, rule: getRoutingRule(d.apiService) });
}
