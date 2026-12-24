import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";

const agencySchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(20).optional(),
  contactEmail: z.string().email().optional().or(z.literal("")),
  contactPhone: z.string().max(30).optional(),
  dailyRequestLimit: z.number().int().min(10).max(1000000).optional(),
  monthlyRequestLimit: z.number().int().min(100).max(10000000).optional(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.AGENCIES_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = db
    .prepare(`
      SELECT a.*,
        (SELECT COUNT(*) FROM users u WHERE u.agency_id = a.id) as member_count,
        (SELECT COUNT(*) FROM verification_requests vr WHERE vr.agency_id = a.id) as lookup_count
      FROM agencies a
      ORDER BY a.created_at DESC
    `)
    .all();

  return NextResponse.json({ agencies: rows });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.AGENCIES_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = agencySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid agency data" }, { status: 400 });
  }

  const db = getDb();
  const id = newId("agy");
  const code = (parsed.data.code || `AGY-${Date.now().toString(36).toUpperCase().slice(-5)}`).toUpperCase();
  const ts = nowIso();

  try {
    db.prepare(`
      INSERT INTO agencies (id, name, code, contact_email, contact_phone, status, daily_request_limit, monthly_request_limit, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.name.trim(),
      code,
      parsed.data.contactEmail || null,
      parsed.data.contactPhone || null,
      parsed.data.dailyRequestLimit ?? 5000,
      parsed.data.monthlyRequestLimit ?? 100000,
      ts,
      ts
    );
  } catch {
    return NextResponse.json({ error: "Agency code already exists" }, { status: 409 });
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: id,
    action: "AGENCY_CREATED",
    resourceType: "AGENCY",
    resourceId: id,
    details: { name: parsed.data.name, code },
  });

  return NextResponse.json({ id, code }, { status: 201 });
}
