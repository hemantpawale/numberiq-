import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { getActiveDatayugeConfig } from "@/lib/verification-service";

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.API_USAGE_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const scopeAll = isSuperAdmin(auth.user.role);
  const where = scopeAll ? "WHERE 1=1" : "WHERE agency_id = ?";
  const params = scopeAll ? [] : [auth.user.agencyId || "__none__"];

  const todayPrefix = nowIso().slice(0, 10);
  const monthPrefix = nowIso().slice(0, 7);

  const totals = db
    .prepare(`
      SELECT
        COUNT(*) as total_requests,
        SUM(CASE WHEN success = 1 AND is_cached = 0 THEN 1 ELSE 0 END) as successful_live,
        SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) as failed_requests,
        SUM(CASE WHEN is_cached = 1 THEN 1 ELSE 0 END) as cached_results,
        SUM(CASE WHEN is_duplicate_saved = 1 THEN 1 ELSE 0 END) as duplicate_saved,
        ROUND(AVG(duration_ms)) as avg_response_ms,
        COALESCE(SUM(estimated_cost), 0) as estimated_cost
      FROM api_usage_logs
      ${where}
    `)
    .get(...params) as Record<string, number | null>;

  const todayCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM api_usage_logs ${where} AND created_at LIKE ? AND is_cached = 0`)
      .get(...params, `${todayPrefix}%`) as { c: number }
  ).c;

  const monthCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM api_usage_logs ${where} AND created_at LIKE ? AND is_cached = 0`)
      .get(...params, `${monthPrefix}%`) as { c: number }
  ).c;

  const byAgency = db
    .prepare(`
      SELECT COALESCE(a.name, 'Unassigned') as agency_name,
             COUNT(*) as total,
             SUM(CASE WHEN l.success = 1 THEN 1 ELSE 0 END) as succeeded,
             SUM(CASE WHEN l.is_cached = 1 THEN 1 ELSE 0 END) as cached
      FROM api_usage_logs l
      LEFT JOIN agencies a ON a.id = l.agency_id
      ${scopeAll ? "" : "WHERE l.agency_id = ?"}
      GROUP BY a.name
      ORDER BY total DESC
    `)
    .all(...params);

  const byUser = db
    .prepare(`
      SELECT COALESCE(u.full_name, 'System') as user_name,
             COUNT(*) as total,
             SUM(CASE WHEN l.success = 1 THEN 1 ELSE 0 END) as succeeded
      FROM api_usage_logs l
      LEFT JOIN users u ON u.id = l.user_id
      ${scopeAll ? "" : "WHERE l.agency_id = ?"}
      GROUP BY u.full_name
      ORDER BY total DESC
      LIMIT 15
    `)
    .all(...params);

  const cfg = getActiveDatayugeConfig();

  return NextResponse.json({
    summary: {
      totalRequests: totals.total_requests || 0,
      successfulRequests: totals.successful_live || 0,
      failedRequests: totals.failed_requests || 0,
      cachedResults: totals.cached_results || 0,
      duplicateSaved: totals.duplicate_saved || 0,
      avgResponseMs: totals.avg_response_ms || 0,
      estimatedCost: Number((totals.estimated_cost || 0).toFixed(2)),
      todayCount,
      monthCount,
      dailyLimit: cfg.maxDailyRequests,
      monthlyLimit: cfg.maxMonthlyRequests,
      mode: cfg.demoMode ? "DEMO" : "LIVE",
    },
    byAgency,
    byUser,
  });
}
