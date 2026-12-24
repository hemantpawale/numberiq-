import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { normalizeIndianMobile } from "@/lib/phone";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

const contactSchema = z.object({
  fullName: z.string().max(120).optional(),
  customerRef: z.string().max(80).optional(),
  mobileNumber: z.string().min(1, "Mobile number is required"),
  notes: z.string().max(500).optional(),
  tags: z.array(z.string()).optional(),
});

export async function GET(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.CONTACTS_VIEW);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const search = (searchParams.get("search") || "").trim();
  const operator = (searchParams.get("operator") || "").trim();
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.min(100, Math.max(10, parseInt(searchParams.get("pageSize") || "25", 10)));

  const where: string[] = [];
  const params: (string | number)[] = [];
  if (!isSuperAdmin(auth.user.role)) {
    where.push("agency_id = ?");
    params.push(auth.user.agencyId || "__none__");
  }
  if (search) {
    where.push("(normalized_number LIKE ? OR full_name LIKE ? OR customer_ref LIKE ? OR tags_json LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  if (operator) {
    where.push("current_operator = ?");
    params.push(operator);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const db = getDb();
  const total = (db.prepare(`SELECT COUNT(*) as c FROM contacts ${whereSql}`).get(...params) as { c: number }).c;
  const rows = db
    .prepare(`SELECT * FROM contacts ${whereSql} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
    .all(...params, pageSize, (page - 1) * pageSize);

  return NextResponse.json({
    contacts: rows,
    pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
  });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.CONTACTS_EDIT);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = contactSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid contact" }, { status: 400 });
  }

  const norm = normalizeIndianMobile(parsed.data.mobileNumber);
  if (!norm.isValid || !norm.normalized) {
    return NextResponse.json({ error: norm.error || "Invalid Indian mobile number" }, { status: 400 });
  }

  const db = getDb();
  const ts = nowIso();
  const existing = db
    .prepare("SELECT id FROM contacts WHERE normalized_number = ? AND (agency_id = ? OR (agency_id IS NULL AND ? IS NULL))")
    .get(norm.normalized, auth.user.agencyId, auth.user.agencyId) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE contacts
      SET full_name = COALESCE(?, full_name), customer_ref = COALESCE(?, customer_ref),
          notes = COALESCE(?, notes), tags_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      parsed.data.fullName || null,
      parsed.data.customerRef || null,
      parsed.data.notes || null,
      JSON.stringify(parsed.data.tags || []),
      ts,
      existing.id
    );
    return NextResponse.json({ id: existing.id, merged: true });
  }

  const id = newId("cnt");
  db.prepare(`
    INSERT INTO contacts (
      id, agency_id, created_by_id, customer_ref, full_name, original_number, normalized_number,
      country_code, format_valid, notes, tags_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '+91', 1, ?, ?, ?, ?)
  `).run(
    id,
    auth.user.agencyId,
    auth.user.id,
    parsed.data.customerRef || null,
    parsed.data.fullName || null,
    norm.original,
    norm.normalized,
    parsed.data.notes || null,
    JSON.stringify(parsed.data.tags || []),
    ts,
    ts
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "CONTACT_CREATED",
    resourceType: "CONTACT",
    resourceId: id,
  });

  return NextResponse.json({ id, merged: false }, { status: 201 });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.CONTACTS_EDIT);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Contact id required" }, { status: 400 });
  }
  const db = getDb();
  if (isSuperAdmin(auth.user.role)) {
    db.prepare("DELETE FROM contacts WHERE id = ?").run(id);
  } else {
    db.prepare("DELETE FROM contacts WHERE id = ? AND agency_id = ?").run(id, auth.user.agencyId || "__none__");
  }
  return NextResponse.json({ ok: true });
}
