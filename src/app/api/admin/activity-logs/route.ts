import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";

export async function GET(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.API_CONFIG_MANAGE);
  if (!auth.ok) return auth.response;

  const url = new URL(req.url);
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const pageSize = Math.min(Math.max(1, Number(url.searchParams.get("pageSize") || 25)), 100);
  const offset = (page - 1) * pageSize;

  const search = (url.searchParams.get("search") || "").trim();
  const provider = (url.searchParams.get("provider") || "").trim();
  const status = (url.searchParams.get("status") || "").trim();
  const billingStatus = (url.searchParams.get("billingStatus") || "").trim();
  const format = (url.searchParams.get("format") || "json").toLowerCase();

  const conditions: string[] = ["1=1"];
  const params: (string | number)[] = [];

  if (search) {
    conditions.push(
      "(l.request_ref LIKE ? OR l.provider_order_id LIKE ? OR l.internal_error_code LIKE ? OR l.provider_message_code LIKE ?)"
    );
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }
  if (provider) {
    conditions.push("l.provider_name = ?");
    params.push(provider);
  }
  if (status) {
    conditions.push("l.request_status = ?");
    params.push(status);
  }
  if (billingStatus) {
    conditions.push("l.billing_status = ?");
    params.push(billingStatus);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const db = getDb();

  if (format === "csv") {
    const rows = db
      .prepare(`
        SELECT l.request_ref, l.provider_name, l.api_service, l.created_at,
               l.request_status, l.http_status, l.provider_message_code,
               l.internal_error_code, l.duration_ms, l.billing_status,
               l.provider_order_id, u.full_name as user_name
        FROM api_transaction_ledger l
        LEFT JOIN users u ON u.id = l.user_id
        ${where}
        ORDER BY l.created_at DESC
        LIMIT 5000
      `)
      .all(...params) as Record<string, unknown>[];

    const header =
      "Request ID,Provider,Service,Timestamp,Status,HTTP,Provider Code,Internal Error,Duration (ms),Charge Status,Order ID,User";
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? "" : String(v);
      const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const lines = rows.map((r) =>
      [
        r.request_ref,
        r.provider_name,
        r.api_service,
        r.created_at,
        r.request_status,
        r.http_status,
        r.provider_message_code,
        r.internal_error_code,
        r.duration_ms,
        r.billing_status,
        r.provider_order_id,
        r.user_name,
      ]
        .map(esc)
        .join(",")
    );

    return new NextResponse([header, ...lines].join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="NumberIQ-API-Activity-Logs.csv"',
      },
    });
  }

  const total = (
    db
      .prepare(`SELECT COUNT(*) as c FROM api_transaction_ledger l ${where}`)
      .get(...params) as { c: number }
  ).c;

  const items = db
    .prepare(`
      SELECT l.id, l.request_id, l.request_ref, l.provider_name, l.api_service,
             l.lookup_mode, l.request_status, l.http_status, l.provider_message_code,
             l.internal_error_code, l.provider_order_id, l.provider_charged,
             l.billing_status, l.duration_ms, l.admin_message, l.created_at,
             u.full_name as user_name
      FROM api_transaction_ledger l
      LEFT JOIN users u ON u.id = l.user_id
      ${where}
      ORDER BY l.created_at DESC
      LIMIT ? OFFSET ?
    `)
    .all(...params, pageSize, offset);

  return NextResponse.json({
    items,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
}
