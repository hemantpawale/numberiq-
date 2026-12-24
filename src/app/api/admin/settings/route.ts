import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.SETTINGS_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db.prepare("SELECT * FROM application_settings ORDER BY category, key").all();
  return NextResponse.json({ settings: rows });
}

export async function PUT(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.SETTINGS_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const updates = Array.isArray(body?.settings) ? body.settings : [];
  const db = getDb();
  const ts = nowIso();
  const stmt = db.prepare("UPDATE application_settings SET value_json = ?, updated_at = ? WHERE key = ?");

  for (const u of updates) {
    if (u?.key) {
      stmt.run(JSON.stringify(u.value), ts, String(u.key));
    }
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "SYSTEM_SETTINGS_UPDATED",
    resourceType: "SETTINGS",
    details: { keys: updates.map((u: { key?: string }) => u.key) },
  });

  return NextResponse.json({ ok: true });
}
