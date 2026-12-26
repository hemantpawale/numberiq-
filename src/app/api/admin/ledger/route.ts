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

  const billingStatus = url.searchParams.get("billingStatus") || "";
  const requestStatus = url.searchParams.get("requestStatus") || "";
  const errorCode = url.searchParams.get("errorCode") || "";
  const provider = url.searchParams.get("provider") || "";
  const format = url.searchParams.get("format") || "json";

  const conditions: string[] = ["1=1"];
  const params: (string | number)[] = [];

  if (billingStatus) {
    conditions.push("l.billing_status = ?");
    params.push(billingStatus);
  }
  if (requestStatus) {
    conditions.push("l.request_status = ?");
    params.push(requestStatus);
  }
  if (errorCode) {
    conditions.push("l.internal_error_code = ?");
    params.push(errorCode);
  }
  if (provider) {
    conditions.push("l.provider_name = ?");
    params.push(provider);
  }

  const where = `WHERE ${conditions.join(" AND ")}`;
  const db = getDb();

  if (format === "csv") {
    const rows = db
      .prepare(`
        SELECT l.request_ref, l.provider_name, l.api_service, l.lookup_mode, l.request_status,
               l.internal_error_code, l.provider_message_code, l.provider_order_id, l.http_status,
               l.provider_charged, l.provider_charge_paise, l.estimated_cost_paise, l.customer_charge_paise,
               l.currency, l.billing_status, l.duration_ms, l.created_at, l.reconciled_at
        FROM api_transaction_ledger l
        ${where}
        ORDER BY l.created_at DESC
        LIMIT 5000
      `)
      .all(...params) as Record<string, unknown>[];

    const header =
      "Request Ref,Provider,Service,Mode,Request Status,Error Code,Provider Code,Order ID,HTTP,Charged,Actual Charge (INR),Est. Cost (INR),Customer Charge (INR),Currency,Billing Status,Duration (ms),Created At,Reconciled At";
    const lines = rows.map((r) => {
      const esc = (v: unknown) => {
        const s = v === null || v === undefined ? "" : String(v);
        const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${safe.replace(/"/g, '""')}"`;
      };
      const fmtPaise = (p: unknown) =>
        p === null || p === undefined ? "Unknown" : (Number(p) / 100).toFixed(4);
      return [
        r.request_ref,
        r.provider_name,
        r.api_service,
        r.lookup_mode,
        r.request_status,
        r.internal_error_code,
        r.provider_message_code,
        r.provider_order_id,
        r.http_status,
        r.provider_charged === null ? "Unknown" : r.provider_charged ? "Yes" : "No",
        fmtPaise(r.provider_charge_paise),
        fmtPaise(r.estimated_cost_paise),
        fmtPaise(r.customer_charge_paise),
        r.currency,
        r.billing_status,
        r.duration_ms,
        r.created_at,
        r.reconciled_at,
      ]
        .map(esc)
        .join(",");
    });

    return new NextResponse([header, ...lines].join("\r\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="NumberIQ-API-Ledger.csv"',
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
      SELECT l.*, u.full_name as user_name, a.name as agency_name
      FROM api_transaction_ledger l
      LEFT JOIN users u ON u.id = l.user_id
      LEFT JOIN agencies a ON a.id = l.agency_id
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
