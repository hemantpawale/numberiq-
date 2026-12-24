import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb, writeAuditLog } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.HISTORY_VIEW);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.min(100, Math.max(10, parseInt(searchParams.get("pageSize") || "20", 10)));
  const search = (searchParams.get("search") || "").trim();
  const operator = (searchParams.get("operator") || "").trim();
  const circle = (searchParams.get("circle") || "").trim();
  const status = (searchParams.get("status") || "").trim();
  const mode = (searchParams.get("mode") || "").trim();
  const cached = (searchParams.get("cached") || "").trim();
  const dateFrom = (searchParams.get("dateFrom") || "").trim();
  const dateTo = (searchParams.get("dateTo") || "").trim();
  const sortBy = searchParams.get("sortBy") || "created_at";
  const sortDir = searchParams.get("sortDir") === "asc" ? "ASC" : "DESC";

  const where: string[] = [];
  const params: (string | number)[] = [];

  if (!isSuperAdmin(auth.user.role)) {
    where.push("r.agency_id = ?");
    params.push(auth.user.agencyId || "__none__");
  }
  if (search) {
    where.push("(r.normalized_number LIKE ? OR r.original_input LIKE ? OR r.request_ref LIKE ? OR r.customer_name LIKE ? OR r.customer_ref LIKE ?)");
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }
  if (operator) {
    where.push("res.normalized_operator = ?");
    params.push(operator);
  }
  if (circle) {
    where.push("res.telecom_circle = ?");
    params.push(circle);
  }
  if (status) {
    where.push("r.status = ?");
    params.push(status);
  }
  if (mode) {
    where.push("r.lookup_mode = ?");
    params.push(mode);
  }
  if (cached === "true") {
    where.push("r.is_cached = 1");
  } else if (cached === "false") {
    where.push("r.is_cached = 0");
  }
  if (dateFrom) {
    where.push("r.created_at >= ?");
    params.push(dateFrom);
  }
  if (dateTo) {
    where.push("r.created_at <= ?");
    params.push(`${dateTo}T23:59:59.999Z`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const allowedSort: Record<string, string> = {
    created_at: "r.created_at",
    normalized_number: "r.normalized_number",
    operator: "res.normalized_operator",
    circle: "res.telecom_circle",
    status: "r.status",
    processing_ms: "r.processing_ms",
  };
  const orderCol = allowedSort[sortBy] || "r.created_at";

  const db = getDb();
  const total = (
    db
      .prepare(`
        SELECT COUNT(*) as c
        FROM verification_requests r
        LEFT JOIN verification_results res ON res.request_id = r.id
        ${whereSql}
      `)
      .get(...params) as { c: number }
  ).c;

  const rows = db
    .prepare(`
      SELECT
        r.id, r.request_ref, r.customer_ref, r.customer_name, r.original_input,
        r.normalized_number, r.format_valid, r.status, r.lookup_mode, r.provider_name,
        r.api_version, r.is_cached, r.processing_ms, r.error_reason, r.created_at,
        res.raw_operator, res.normalized_operator, res.telecom_circle, res.mnp_status,
        res.verified_at, a.name as agency_name, u.full_name as user_name
      FROM verification_requests r
      LEFT JOIN verification_results res ON res.request_id = r.id
      LEFT JOIN agencies a ON a.id = r.agency_id
      LEFT JOIN users u ON u.id = r.user_id
      ${whereSql}
      ORDER BY ${orderCol} ${sortDir}
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, (page - 1) * pageSize);

  return NextResponse.json({
    rows,
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  });
}

export async function DELETE(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.HISTORY_DELETE);
  if (!auth.ok) return auth.response;

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? (body.ids as string[]).filter(Boolean) : [];
  if (ids.length === 0) {
    return NextResponse.json({ error: "No records selected for deletion" }, { status: 400 });
  }

  const db = getDb();
  const placeholders = ids.map(() => "?").join(",");
  if (isSuperAdmin(auth.user.role)) {
    db.prepare(`DELETE FROM verification_requests WHERE id IN (${placeholders})`).run(...ids);
  } else {
    db.prepare(
      `DELETE FROM verification_requests WHERE id IN (${placeholders}) AND agency_id = ?`
    ).run(...ids, auth.user.agencyId || "__none__");
  }

  writeAuditLog({
    userId: auth.user.id,
    agencyId: auth.user.agencyId,
    action: "HISTORY_BULK_DELETE",
    resourceType: "VERIFICATION",
    details: { count: ids.length },
  });

  return NextResponse.json({ deleted: ids.length });
}
