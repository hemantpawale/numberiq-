import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { getActiveDatayugeConfig } from "@/lib/verification-service";

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.DASHBOARD_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const scopeAll = isSuperAdmin(auth.user.role);
  const userFilter = scopeAll ? "" : "WHERE user_id = ?";
  const userAnd = scopeAll ? "WHERE 1=1" : "WHERE user_id = ?";
  const jobFilter = scopeAll ? "" : "WHERE created_by_id = ?";
  const resAnd = scopeAll
    ? "WHERE 1=1"
    : "WHERE request_id IN (SELECT id FROM verification_requests WHERE user_id = ?)";
  const params = scopeAll ? [] : [auth.user.id];

  const todayPrefix = nowIso().slice(0, 10);

  const reqStats = db
    .prepare(`
      SELECT
        COUNT(*) as total_requests,
        SUM(CASE WHEN status IN ('SUCCESS', 'CACHED') THEN 1 ELSE 0 END) as verified_count,
        SUM(CASE WHEN status = 'INVALID' THEN 1 ELSE 0 END) as invalid_count,
        SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) as failed_count,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending_count,
        SUM(CASE WHEN is_cached = 1 THEN 1 ELSE 0 END) as cached_count
      FROM verification_requests
      ${userFilter}
    `)
    .get(...params) as Record<string, number | null>;

  const jobStats = db
    .prepare(`
      SELECT
        COALESCE(SUM(total_records), 0) as total_uploaded,
        COALESCE(SUM(duplicate_records), 0) as total_duplicates,
        SUM(CASE WHEN status IN ('PROCESSING', 'QUEUED') THEN 1 ELSE 0 END) as active_jobs
      FROM verification_jobs
      ${jobFilter}
    `)
    .get(...params) as Record<string, number | null>;

  const todayUsage = (
    db
      .prepare(`
        SELECT COUNT(*) as c FROM api_usage_logs
        ${userAnd} AND created_at LIKE ? AND is_cached = 0
      `)
      .get(...params, `${todayPrefix}%`) as { c: number }
  ).c;

  // Operator distribution
  const operators = db
    .prepare(`
      SELECT normalized_operator as name, COUNT(*) as value
      FROM verification_results
      ${resAnd} AND status = 'SUCCESS'
      GROUP BY normalized_operator
      ORDER BY value DESC
    `)
    .all(...params) as { name: string; value: number }[];

  // Circle distribution (top 8)
  const circles = db
    .prepare(`
      SELECT telecom_circle as name, COUNT(*) as value
      FROM verification_results
      ${resAnd} AND status = 'SUCCESS' AND telecom_circle != 'Not Available'
      GROUP BY telecom_circle
      ORDER BY value DESC
      LIMIT 8
    `)
    .all(...params) as { name: string; value: number }[];

  // Last 7 days daily trend
  const dailyTrend: { date: string; label: string; success: number; failed: number; cached: number }[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const isoDay = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
    const row = db
      .prepare(`
        SELECT
          SUM(CASE WHEN status = 'SUCCESS' AND is_cached = 0 THEN 1 ELSE 0 END) as s,
          SUM(CASE WHEN status IN ('FAILED', 'INVALID') THEN 1 ELSE 0 END) as f,
          SUM(CASE WHEN is_cached = 1 THEN 1 ELSE 0 END) as c
        FROM verification_requests
        ${userAnd} AND created_at LIKE ?
      `)
      .get(...params, `${isoDay}%`) as { s: number | null; f: number | null; c: number | null };
    dailyTrend.push({
      date: isoDay,
      label,
      success: row.s || 0,
      failed: row.f || 0,
      cached: row.c || 0,
    });
  }

  // Recent verifications
  const recentActivity = db
    .prepare(`
      SELECT
        r.id, r.request_ref, r.original_input, r.normalized_number, r.status,
        r.lookup_mode, r.is_cached, r.processing_ms, r.created_at,
        res.normalized_operator, res.telecom_circle
      FROM verification_requests r
      LEFT JOIN verification_results res ON res.request_id = r.id
      ${scopeAll ? "" : "WHERE r.user_id = ?"}
      ORDER BY r.created_at DESC
      LIMIT 8
    `)
    .all(...params);

  // Recent / active jobs
  const recentJobs = db
    .prepare(`
      SELECT id, job_code, name, status, lookup_mode, total_records, processed_records,
             success_records, failed_records, invalid_records, duplicate_records, created_at
      FROM verification_jobs
      ${jobFilter}
      ORDER BY created_at DESC
      LIMIT 5
    `)
    .all(...params);

  // Recent notifications
  const notifications = db
    .prepare(`
      SELECT id, type, title, message, link_url, is_read, created_at
      FROM notifications
      WHERE user_id = ? OR user_id IS NULL
      ORDER BY created_at DESC
      LIMIT 5
    `)
    .all(auth.user.id);

  const cfg = getActiveDatayugeConfig();
  const cfgRow = db
    .prepare("SELECT last_health_status, last_health_message, last_health_check_at FROM provider_configurations WHERE provider_name = ?")
    .get(cfg.providerName) as { last_health_status: string; last_health_message: string | null; last_health_check_at: string | null } | undefined;

  return NextResponse.json({
    kpis: {
      totalUploaded: (jobStats.total_uploaded || 0) + (reqStats.total_requests || 0),
      totalVerified: reqStats.verified_count || 0,
      invalidNumbers: reqStats.invalid_count || 0,
      duplicateNumbers: jobStats.total_duplicates || 0,
      successfulLookups: reqStats.verified_count || 0,
      failedLookups: reqStats.failed_count || 0,
      pendingLookups: reqStats.pending_count || 0,
      cachedLookups: reqStats.cached_count || 0,
      todayApiUsage: todayUsage,
      activeJobs: jobStats.active_jobs || 0,
    },
    apiStatus: {
      providerName: cfg.providerName,
      mode: cfg.demoMode ? "DEMO" : "LIVE",
      isEnabled: cfg.isEnabled,
      version: cfg.apiVersion,
      healthStatus: cfgRow?.last_health_status || "DEMO_MODE",
      healthMessage: cfgRow?.last_health_message || "Running in Demo Mode",
      lastCheckAt: cfgRow?.last_health_check_at || null,
      dailyLimit: cfg.maxDailyRequests,
    },
    charts: {
      operators,
      circles,
      dailyTrend,
      comparison: [
        { name: "Success", value: (reqStats.verified_count || 0) - (reqStats.cached_count || 0) },
        { name: "Cached", value: reqStats.cached_count || 0 },
        { name: "Failed", value: reqStats.failed_count || 0 },
        { name: "Invalid", value: reqStats.invalid_count || 0 },
      ],
    },
    recentActivity,
    recentJobs,
    notifications,
  });
}
