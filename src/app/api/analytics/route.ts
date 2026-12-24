import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.ANALYTICS_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const scopeAll = isSuperAdmin(auth.user.role);
  const resWhere = scopeAll
    ? "WHERE 1=1"
    : "WHERE request_id IN (SELECT id FROM verification_requests WHERE user_id = ?)";
  const reqWhere = scopeAll ? "WHERE 1=1" : "WHERE user_id = ?";
  const params = scopeAll ? [] : [auth.user.id];

  const operators = db
    .prepare(`
      SELECT normalized_operator as operator, COUNT(*) as count,
             ROUND(AVG(processing_ms)) as avg_ms
      FROM verification_results
      ${resWhere} AND status = 'SUCCESS'
      GROUP BY normalized_operator
      ORDER BY count DESC
    `)
    .all(...params);

  const circles = db
    .prepare(`
      SELECT telecom_circle as circle, COUNT(*) as count
      FROM verification_results
      ${resWhere} AND status = 'SUCCESS' AND telecom_circle != 'Not Available'
      GROUP BY telecom_circle
      ORDER BY count DESC
      LIMIT 15
    `)
    .all(...params);

  const rawBreakdown = db
    .prepare(`
      SELECT COALESCE(raw_operator, 'Unknown') as raw_operator,
             normalized_operator, COUNT(*) as count
      FROM verification_results
      ${resWhere} AND status = 'SUCCESS'
      GROUP BY raw_operator, normalized_operator
      ORDER BY count DESC
      LIMIT 20
    `)
    .all(...params);

  const modes = db
    .prepare(`
      SELECT lookup_mode as mode, COUNT(*) as count
      FROM verification_requests
      ${reqWhere}
      GROUP BY lookup_mode
    `)
    .all(...params);

  const statusTotals = db
    .prepare(`
      SELECT status, COUNT(*) as count
      FROM verification_requests
      ${reqWhere}
      GROUP BY status
    `)
    .all(...params);

  return NextResponse.json({
    operators,
    circles,
    rawBreakdown,
    modes,
    statusTotals,
  });
}
