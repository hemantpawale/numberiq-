import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { hashPassword } from "@/lib/crypto";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

const createUserSchema = z.object({
  fullName: z.string().min(2).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["SUPER_ADMIN", "AGENCY_ADMIN", "MANAGER", "EMPLOYEE", "VIEWER"]),
  agencyId: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.USERS_MANAGE);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = isSuperAdmin(auth.user.role)
    ? db
        .prepare(`
          SELECT u.id, u.email, u.full_name, u.phone, u.role, u.agency_id, a.name as agency_name,
                 u.status, u.last_login_at, u.created_at
          FROM users u
          LEFT JOIN agencies a ON a.id = u.agency_id
          ORDER BY u.created_at DESC
        `)
        .all()
    : db
        .prepare(`
          SELECT u.id, u.email, u.full_name, u.phone, u.role, u.agency_id, a.name as agency_name,
                 u.status, u.last_login_at, u.created_at
          FROM users u
          LEFT JOIN agencies a ON a.id = u.agency_id
          WHERE u.agency_id = ?
          ORDER BY u.created_at DESC
        `)
        .all(auth.user.agencyId || "__none__");

  return NextResponse.json({ users: rows });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.USERS_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid user data" }, { status: 400 });
  }

  const d = parsed.data;
  if (!isSuperAdmin(auth.user.role) && d.role === "SUPER_ADMIN") {
    return NextResponse.json({ error: "Only Super Admin can create Super Admin accounts" }, { status: 403 });
  }

  const db = getDb();
  const email = d.email.trim().toLowerCase();
  if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
    return NextResponse.json({ error: "Email already registered" }, { status: 409 });
  }

  const id = newId("usr");
  const ts = nowIso();
  const hash = await hashPassword(d.password);
  const targetAgency = isSuperAdmin(auth.user.role) ? d.agencyId || auth.user.agencyId : auth.user.agencyId;

  db.prepare(`
    INSERT INTO users (id, email, password_hash, full_name, phone, role, agency_id, status, email_verified, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', 1, ?, ?)
  `).run(id, email, hash, d.fullName.trim(), d.phone || null, d.role, targetAgency, ts, ts);

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "USER_CREATED",
    resourceType: "USER",
    resourceId: id,
    details: { role: d.role, email },
  });

  return NextResponse.json({ id }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.USERS_MANAGE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const id = String(body?.id || "");
  if (!id) return NextResponse.json({ error: "User id required" }, { status: 400 });

  const db = getDb();
  const target = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as Record<string, unknown> | undefined;
  if (!target) return NextResponse.json({ error: "User not found" }, { status: 404 });

  if (!isSuperAdmin(auth.user.role) && target.agency_id !== auth.user.agencyId) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const nextStatus = body.status && ["ACTIVE", "SUSPENDED"].includes(body.status) ? body.status : target.status;
  const nextRole =
    isSuperAdmin(auth.user.role) &&
    body.role &&
    ["SUPER_ADMIN", "AGENCY_ADMIN", "MANAGER", "EMPLOYEE", "VIEWER"].includes(body.role)
      ? body.role
      : target.role;

  db.prepare("UPDATE users SET status = ?, role = ?, updated_at = ? WHERE id = ?").run(
    nextStatus,
    nextRole,
    nowIso(),
    id
  );

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "USER_UPDATED",
    resourceType: "USER",
    resourceId: id,
    details: { status: nextStatus, role: nextRole },
  });

  return NextResponse.json({ ok: true });
}
