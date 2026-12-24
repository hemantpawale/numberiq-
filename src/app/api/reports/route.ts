import { NextResponse } from "next/server";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { generateReportFile, type ExportRow } from "@/lib/reports";

const genSchema = z.object({
  name: z.string().min(2).max(120),
  reportType: z.enum([
    "VERIFICATION_SUMMARY",
    "OPERATOR_REPORT",
    "CIRCLE_REPORT",
    "FAILED_LOOKUPS",
    "INVALID_NUMBERS",
    "BULK_VERIFICATION",
  ]),
  format: z.enum(["XLSX", "CSV", "JSON"]),
  jobId: z.string().optional(),
  operator: z.string().optional(),
  status: z.string().optional(),
});

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.REPORTS_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const rows = isSuperAdmin(auth.user.role)
    ? db.prepare("SELECT * FROM generated_reports ORDER BY created_at DESC LIMIT 100").all()
    : db
        .prepare("SELECT * FROM generated_reports WHERE agency_id = ? ORDER BY created_at DESC LIMIT 100")
        .all(auth.user.agencyId || "__none__");

  return NextResponse.json({ reports: rows });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.REPORTS_EXPORT);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const parsed = genSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid report request" }, { status: 400 });
  }

  const db = getDb();
  const d = parsed.data;
  let rows: ExportRow[] = [];

  if (d.jobId) {
    const items = db
      .prepare("SELECT * FROM verification_job_items WHERE job_id = ? ORDER BY row_number ASC")
      .all(d.jobId) as Record<string, unknown>[];
    rows = items.map((it) => ({
      customerRef: (it.customer_ref as string) || null,
      customerName: (it.customer_name as string) || null,
      originalNumber: String(it.original_number),
      normalizedNumber: (it.normalized_number as string) || null,
      currentOperator: (it.normalized_operator as string) || null,
      rawOperator: (it.raw_operator as string) || null,
      telecomCircle: (it.telecom_circle as string) || null,
      mnpStatus: (it.mnp_status as string) || "Not Available",
      formatValid: Boolean(it.format_valid),
      status: String(it.status),
      lookupMode: String(it.lookup_mode || "DEMO"),
      errorReason: (it.error_reason as string) || null,
      providerName: (it.provider_name as string) || null,
      processingMs: (it.processing_ms as number) ?? null,
      verifiedAt: (it.verified_at as string) || null,
    }));
  } else {
    const where: string[] = [];
    const params: string[] = [];
    if (!isSuperAdmin(auth.user.role)) {
      where.push("r.agency_id = ?");
      params.push(auth.user.agencyId || "__none__");
    }
    if (d.reportType === "FAILED_LOOKUPS") {
      where.push("r.status = 'FAILED'");
    } else if (d.reportType === "INVALID_NUMBERS") {
      where.push("r.status = 'INVALID'");
    } else if (d.status) {
      where.push("r.status = ?");
      params.push(d.status);
    }
    if (d.operator) {
      where.push("res.normalized_operator = ?");
      params.push(d.operator);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const rawRows = db
      .prepare(`
        SELECT r.*, res.raw_operator, res.normalized_operator, res.telecom_circle,
               res.mnp_status, res.verified_at
        FROM verification_requests r
        LEFT JOIN verification_results res ON res.request_id = r.id
        ${whereSql}
        ORDER BY r.created_at DESC
        LIMIT 10000
      `)
      .all(...params) as Record<string, unknown>[];

    rows = rawRows.map((it) => ({
      customerRef: (it.customer_ref as string) || null,
      customerName: (it.customer_name as string) || null,
      originalNumber: String(it.original_input),
      normalizedNumber: (it.normalized_number as string) || null,
      currentOperator: (it.normalized_operator as string) || null,
      rawOperator: (it.raw_operator as string) || null,
      telecomCircle: (it.telecom_circle as string) || null,
      mnpStatus: (it.mnp_status as string) || "Not Available",
      formatValid: Boolean(it.format_valid),
      status: String(it.status),
      lookupMode: String(it.lookup_mode || "DEMO"),
      errorReason: (it.error_reason as string) || null,
      providerName: (it.provider_name as string) || null,
      processingMs: (it.processing_ms as number) ?? null,
      verifiedAt: (it.verified_at as string) || (it.created_at as string) || null,
    }));
  }

  const report = await generateReportFile({
    name: d.name,
    reportType: d.reportType,
    format: d.format,
    rows,
    agencyId: auth.user.agencyId,
    createdById: auth.user.id,
    jobId: d.jobId || null,
    filters: { operator: d.operator, status: d.status },
  });

  createNotification({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    type: "SUCCESS",
    category: "REPORT",
    title: "Report Ready for Download",
    message: `${d.name} (${d.format} — ${rows.length} rows) has been generated.`,
    linkUrl: "/reports",
  });

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "REPORT_GENERATED",
    resourceType: "REPORT",
    resourceId: report.id,
    details: { format: d.format, rowCount: rows.length },
  });

  return NextResponse.json({ report }, { status: 201 });
}
