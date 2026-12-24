import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.AUDIT_LOGS_VIEW);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const action = (searchParams.get("action") || "").trim();
  const where: string[] = [];
  const params: string[] = [];

  if (!isSuperAdmin(auth.user.role)) {
    where.push("l.agency_id = ?");
    params.push(auth.user.agencyId || "__none__");
  }
  if (action) {
    where.push("l.action LIKE ?");
    params.push(`%${action}%`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const db = getDb();
  const logs = db
    .prepare(`
      SELECT l.*, u.full_name as user_name, u.email as user_email, a.name as agency_name
      FROM audit_logs l
      LEFT JOIN users u ON u.id = l.user_id
      LEFT JOIN agencies a ON a.id = l.agency_id
      ${whereSql}
      ORDER BY l.created_at DESC
      LIMIT 150
    `)
    .all(...params);

  return NextResponse.json({ logs });
}
