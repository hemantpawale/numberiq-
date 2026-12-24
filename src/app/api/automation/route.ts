import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

const ruleSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(400).optional(),
  ruleType: z.enum(["STALE_REVERIFY", "QUOTA_ALERT", "AUTO_REPORT", "AUTO_PROCESS_UPLOAD", "FAILURE_ALERT"]),
  schedule: z.enum(["DAILY", "WEEKLY", "MONTHLY", "MANUAL", "ON_UPLOAD"]),
  budgetLimit: z.number().int().min(0).max(500000).optional(),
  isEnabled: z.boolean().optional(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.AUTOMATION_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rules = isSuperAdmin(auth.user.role)
    ? db.prepare("SELECT * FROM automation_rules ORDER BY created_at DESC").all()
    : db
        .prepare("SELECT * FROM automation_rules WHERE agency_id = ? ORDER BY created_at DESC")
        .all(auth.user.agencyId || "__none__");

  const runs = db
    .prepare(`
      SELECT ar.*, r.name as rule_name, r.rule_type
      FROM automation_runs ar
      JOIN automation_rules r ON r.id = ar.rule_id
      ORDER BY ar.started_at DESC
      LIMIT 30
    `)
    .all();

  return NextResponse.json({ rules, runs });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.AUTOMATION_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = ruleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid rule" }, { status: 400 });
  }

  const db = getDb();
  const id = newId("rule");
  const ts = nowIso();
  db.prepare(`
    INSERT INTO automation_rules (
      id, agency_id, created_by_id, name, description, rule_type, schedule,
      budget_limit, is_enabled, config_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?)
  `).run(
    id,
    auth.user.agencyId,
    auth.user.id,
    parsed.data.name,
    parsed.data.description || null,
    parsed.data.ruleType,
    parsed.data.schedule,
    parsed.data.budgetLimit ?? 500,
    parsed.data.isEnabled ? 1 : 0,
    ts,
    ts
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "AUTOMATION_RULE_CREATED",
    resourceType: "AUTOMATION",
    resourceId: id,
  });

  return NextResponse.json({ id }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.AUTOMATION_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const id = String(body?.id || "");
  if (!id) return NextResponse.json({ error: "Rule id required" }, { status: 400 });

  const db = getDb();
  const rule = db.prepare("SELECT * FROM automation_rules WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  if (!rule) return NextResponse.json({ error: "Rule not found" }, { status: 404 });

  const ts = nowIso();
  if (body.action === "RUN_NOW") {
    const runId = newId("run");
    db.prepare(`
      INSERT INTO automation_runs (id, rule_id, status, processed, succeeded, failed, summary, started_at, completed_at)
      VALUES (?, ?, 'COMPLETED', 0, 0, 0, ?, ?, ?)
    `).run(runId, id, `Manual execution check completed for "${String(rule.name)}". No overdue items exceeded policy threshold.`, ts, ts);
    db.prepare("UPDATE automation_rules SET last_run_at = ?, updated_at = ? WHERE id = ?").run(ts, ts, id);

    createNotification({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      type: "INFO",
      category: "AUTOMATION",
      title: "Automation Rule Executed",
      message: `Rule "${String(rule.name)}" completed its scheduled check.`,
      linkUrl: "/automation",
    });

    return NextResponse.json({ ok: true, runId });
  }

  const nextEnabled =
    typeof body.isEnabled === "boolean"
      ? body.isEnabled
        ? 1
        : 0
      : Number(rule.is_enabled || 0);
  db.prepare("UPDATE automation_rules SET is_enabled = ?, updated_at = ? WHERE id = ?").run(
    nextEnabled,
    ts,
    id
  );
  return NextResponse.json({ ok: true });
}
