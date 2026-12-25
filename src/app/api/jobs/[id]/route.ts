import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, nowIso, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { getJobProgress, recalcJobCounters, startJobProcessing } from "@/lib/job-runner";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(PERMISSIONS.HISTORY_VIEW);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const job = db
    .prepare("SELECT * FROM verification_jobs WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;

  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }
  if (!isSuperAdmin(auth.user.role) && job.created_by_id !== auth.user.id) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.min(100, Math.max(10, parseInt(searchParams.get("pageSize") || "25", 10)));
  const status = (searchParams.get("status") || "").trim().toUpperCase();

  let where = "WHERE job_id = ?";
  const params: string[] = [id];
  if (status === "SUCCESS") {
    where = "WHERE job_id = ? AND status IN ('SUCCESS', 'CACHED')";
  } else if (status === "PENDING") {
    where = "WHERE job_id = ? AND status = 'PENDING' AND format_valid = 1 AND is_duplicate = 0";
  } else if (status === "INVALID") {
    where = "WHERE job_id = ? AND (status = 'INVALID' OR format_valid = 0)";
  } else if (status === "DUPLICATE") {
    where = "WHERE job_id = ? AND (status = 'DUPLICATE' OR is_duplicate = 1)";
  } else if (status) {
    where = "WHERE job_id = ? AND status = ?";
    params.push(status);
  }

  const totalItems = (
    db.prepare(`SELECT COUNT(*) as c FROM verification_job_items ${where}`).get(...params) as { c: number }
  ).c;

  const items = db
    .prepare(`
      SELECT * FROM verification_job_items
      ${where}
      ORDER BY row_number ASC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, (page - 1) * pageSize);

  const reports = db
    .prepare("SELECT id, report_code, name, format, size_bytes, created_at FROM generated_reports WHERE job_id = ? ORDER BY created_at DESC")
    .all(id);

  return NextResponse.json({
    job,
    progress: getJobProgress(id),
    items,
    reports,
    pagination: { page, pageSize, total: totalItems, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) },
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(PERMISSIONS.BULK_MANAGE);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "").toUpperCase();

  const db = getDb();
  const job = db
    .prepare("SELECT * FROM verification_jobs WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }
  if (!isSuperAdmin(auth.user.role) && job.created_by_id !== auth.user.id) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const ts = nowIso();
  if (action === "PAUSE") {
    db.prepare("UPDATE verification_jobs SET status = 'PAUSED', paused_at = ?, updated_at = ? WHERE id = ?").run(ts, ts, id);
  } else if (action === "RESUME") {
    db.prepare("UPDATE verification_jobs SET status = 'QUEUED', updated_at = ? WHERE id = ?").run(ts, id);
    startJobProcessing(id);
  } else if (action === "CANCEL") {
    db.prepare("UPDATE verification_jobs SET status = 'CANCELLED', completed_at = ?, updated_at = ? WHERE id = ?").run(ts, ts, id);
  } else if (action === "RETRY_FAILED") {
    db.prepare("UPDATE verification_job_items SET status = 'PENDING', error_reason = NULL, updated_at = ? WHERE job_id = ? AND status = 'FAILED'").run(ts, id);
    recalcJobCounters(id);
    db.prepare("UPDATE verification_jobs SET status = 'QUEUED', completed_at = NULL, updated_at = ? WHERE id = ?").run(ts, id);
    startJobProcessing(id);
  } else {
    return NextResponse.json({ error: "Invalid action. Use PAUSE, RESUME, CANCEL, or RETRY_FAILED." }, { status: 400 });
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: `BULK_JOB_${action}`,
    resourceType: "VERIFICATION_JOB",
    resourceId: id,
  });

  return NextResponse.json({ ok: true, progress: getJobProgress(id) });
}
