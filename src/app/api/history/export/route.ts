import { NextResponse } from "next/server";
import JSZip from "jszip";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import {
  EXPORT_FILENAMES,
  buildFourColumnCsvBuffer,
  buildFourColumnWorkbookBuffer,
  itemMatchesStatus,
  type ExportStatusKey,
  type JobExportItem,
} from "@/lib/status-export";

const VALID_KEYS = new Set<ExportStatusKey | "CACHED">([
  "ALL",
  "SUCCESS",
  "CACHED",
  "FAILED",
  "PENDING",
  "INVALID",
  "DUPLICATE",
]);

interface HistoryExportQuery {
  ids?: string[];
  statuses?: string[];
  operator?: string;
  mode?: string;
  dateFrom?: string;
  dateTo?: string;
  jobId?: string;
  search?: string;
  format?: "XLSX" | "CSV";
  outputMode?: "combined" | "separate";
  countsOnly?: boolean;
}

function buildWhereClause(
  user: { id: string; role: "SUPER_ADMIN" | "AGENCY_ADMIN" | "MANAGER" | "EMPLOYEE" | "VIEWER" },
  q: HistoryExportQuery,
  applyUserFilters: boolean
) {
  const where: string[] = [];
  const params: (string | number)[] = [];

  if (!isSuperAdmin(user.role)) {
    where.push("r.user_id = ?");
    params.push(user.id);
  }
  if (applyUserFilters) {
    if (q.ids && q.ids.length > 0) {
      where.push(`r.id IN (${q.ids.map(() => "?").join(",")})`);
      params.push(...q.ids);
    }
    if (q.search) {
      where.push(
        "(r.normalized_number LIKE ? OR r.original_input LIKE ? OR r.request_ref LIKE ? OR r.customer_name LIKE ? OR r.customer_ref LIKE ?)"
      );
      const like = `%${q.search}%`;
      params.push(like, like, like, like, like);
    }
    if (q.operator) {
      where.push("res.normalized_operator = ?");
      params.push(q.operator);
    }
    if (q.mode) {
      where.push("r.lookup_mode = ?");
      params.push(q.mode);
    }
    if (q.jobId) {
      where.push("r.job_id = ?");
      params.push(q.jobId);
    }
    if (q.dateFrom) {
      where.push("r.created_at >= ?");
      params.push(q.dateFrom);
    }
    if (q.dateTo) {
      where.push("r.created_at <= ?");
      params.push(`${q.dateTo}T23:59:59.999Z`);
    }
  }

  return {
    sql: where.length > 0 ? `WHERE ${where.join(" AND ")}` : "",
    params,
  };
}

function mapRowToExportItem(row: Record<string, unknown>, idx: number): JobExportItem {
  return {
    row_number: idx + 1,
    customer_ref: (row.customer_ref as string) || null,
    customer_name: (row.customer_name as string) || null,
    original_number: String(row.original_input || ""),
    original_data_json: (row.customer_name
      ? JSON.stringify({ "Company Name": String(row.customer_name) })
      : null),
    status: String(row.status || "PENDING"),
    is_duplicate: String(row.status || "").toUpperCase() === "DUPLICATE" ? 1 : 0,
    format_valid: Number(row.format_valid ?? 1),
    normalized_operator: (row.normalized_operator as string) || null,
  };
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.REPORTS_VIEW);
  if (!auth.ok) return auth.response;

  const body = (await req.json().catch(() => ({}))) as HistoryExportQuery;
  const db = getDb();

  // Compute exact live counts across ALL visible records
  const allScope = buildWhereClause(auth.user, body, false);
  const countRow = db
    .prepare(`
      SELECT
        COUNT(*) as all_cnt,
        SUM(CASE WHEN r.status IN ('SUCCESS', 'CACHED') THEN 1 ELSE 0 END) as success_cnt,
        SUM(CASE WHEN r.status = 'CACHED' OR r.is_cached = 1 THEN 1 ELSE 0 END) as cached_cnt,
        SUM(CASE WHEN r.status = 'FAILED' THEN 1 ELSE 0 END) as failed_cnt,
        SUM(CASE WHEN r.status = 'PENDING' THEN 1 ELSE 0 END) as pending_cnt,
        SUM(CASE WHEN r.status = 'INVALID' OR r.format_valid = 0 THEN 1 ELSE 0 END) as invalid_cnt,
        SUM(CASE WHEN r.status = 'DUPLICATE' THEN 1 ELSE 0 END) as duplicate_cnt
      FROM verification_requests r
      LEFT JOIN verification_results res ON res.request_id = r.id
      ${allScope.sql}
    `)
    .get(...allScope.params) as Record<string, number | null>;

  if (body.countsOnly) {
    const filteredScope = buildWhereClause(auth.user, { ...body, ids: undefined }, true);
    const filteredCount = (
      db
        .prepare(`
          SELECT COUNT(*) as c
          FROM verification_requests r
          LEFT JOIN verification_results res ON res.request_id = r.id
          ${filteredScope.sql}
        `)
        .get(...filteredScope.params) as { c: number }
    ).c;

    return NextResponse.json({
      counts: {
        all: countRow.all_cnt || 0,
        filtered: filteredCount,
        selected: body.ids?.length || 0,
        success: countRow.success_cnt || 0,
        cached: countRow.cached_cnt || 0,
        failed: countRow.failed_cnt || 0,
        pending: countRow.pending_cnt || 0,
        invalid: countRow.invalid_cnt || 0,
        duplicate: countRow.duplicate_cnt || 0,
      },
    });
  }

  const format: "XLSX" | "CSV" = body.format === "CSV" ? "CSV" : "XLSX";
  const outputMode: "combined" | "separate" = body.outputMode === "separate" ? "separate" : "combined";
  const requestedKeys = (body.statuses || ["ALL"])
    .map((s) => String(s).toUpperCase())
    .filter((s) => VALID_KEYS.has(s as ExportStatusKey | "CACHED"));

  const scope = buildWhereClause(auth.user, body, true);
  const rawRows = db
    .prepare(`
      SELECT r.id, r.customer_ref, r.customer_name, r.original_input, r.status,
             r.format_valid, r.created_at, res.normalized_operator
      FROM verification_requests r
      LEFT JOIN verification_results res ON res.request_id = r.id
      ${scope.sql}
      ORDER BY r.created_at ASC
    `)
    .all(...scope.params) as Record<string, unknown>[];

  const allItems = rawRows.map(mapRowToExportItem);

  if (outputMode === "separate") {
    const keys = requestedKeys.includes("ALL")
      ? (["SUCCESS", "FAILED", "PENDING", "INVALID", "DUPLICATE"] as ExportStatusKey[])
      : (requestedKeys.filter((k) => k !== "CACHED") as ExportStatusKey[]);
    const nonEmpty = keys.filter((k) => allItems.some((it) => itemMatchesStatus(it, k)));
    if (nonEmpty.length === 0) {
      return NextResponse.json({ error: "No matching records to export" }, { status: 404 });
    }

    if (nonEmpty.length === 1) {
      const only = nonEmpty[0];
      const filtered = allItems.filter((it) => itemMatchesStatus(it, only));
      const baseName = EXPORT_FILENAMES[only].replace(/\.xlsx$/i, format === "CSV" ? ".csv" : ".xlsx");
      const buf =
        format === "CSV"
          ? buildFourColumnCsvBuffer(filtered)
          : await buildFourColumnWorkbookBuffer(filtered, only);
      return new Response(new Uint8Array(buf), {
        headers: {
          "Content-Type":
            format === "CSV"
              ? "text/csv; charset=utf-8"
              : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${baseName}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const zip = new JSZip();
    for (const k of nonEmpty) {
      const filtered = allItems.filter((it) => itemMatchesStatus(it, k));
      const extName = EXPORT_FILENAMES[k].replace(/\.xlsx$/i, format === "CSV" ? ".csv" : ".xlsx");
      const fileBuf =
        format === "CSV"
          ? buildFourColumnCsvBuffer(filtered)
          : await buildFourColumnWorkbookBuffer(filtered, k);
      zip.file(extName, fileBuf);
    }
    const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    return new Response(new Uint8Array(zipBuf), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="NumberIQ-Status-Wise-Results.zip"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  const filteredItems =
    requestedKeys.length === 0 || requestedKeys.includes("ALL")
      ? allItems
      : allItems.filter((it) =>
          requestedKeys.some((k) =>
            k === "CACHED"
              ? String(it.status).toUpperCase() === "CACHED"
              : itemMatchesStatus(it, k as ExportStatusKey)
          )
        );

  if (filteredItems.length === 0) {
    return NextResponse.json({ error: "No matching records to export" }, { status: 404 });
  }

  const filenameBase =
    requestedKeys.length === 1 && requestedKeys[0] === "CACHED"
      ? "NumberIQ-Cached.xlsx"
      : requestedKeys.length === 1
        ? EXPORT_FILENAMES[requestedKeys[0] as ExportStatusKey]
        : "NumberIQ-Custom-Results.xlsx";
  const finalName = filenameBase.replace(/\.xlsx$/i, format === "CSV" ? ".csv" : ".xlsx");

  const buffer =
    format === "CSV"
      ? buildFourColumnCsvBuffer(filteredItems)
      : await buildFourColumnWorkbookBuffer(filteredItems, "History");

  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        format === "CSV"
          ? "text/csv; charset=utf-8"
          : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${finalName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
