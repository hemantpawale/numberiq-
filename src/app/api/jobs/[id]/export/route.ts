import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import {
  EXPORT_FILENAMES,
  buildFourColumnWorkbookBuffer,
  buildStatusWiseZipBuffer,
  itemMatchesStatus,
  type ExportStatusKey,
  type JobExportItem,
} from "@/lib/status-export";

const VALID_KEYS = new Set<ExportStatusKey>([
  "ALL",
  "SUCCESS",
  "FAILED",
  "PENDING",
  "INVALID",
  "DUPLICATE",
]);

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(PERMISSIONS.REPORTS_VIEW);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const job = db
    .prepare("SELECT id, job_code, created_by_id FROM verification_jobs WHERE id = ?")
    .get(id) as { id: string; job_code: string; created_by_id: string | null } | undefined;

  if (!job) {
    return NextResponse.json({ error: "Verification job not found" }, { status: 404 });
  }
  if (!isSuperAdmin(auth.user.role) && job.created_by_id !== auth.user.id) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const rawStatuses = (searchParams.get("statuses") || "ALL").toUpperCase();
  const mode = (searchParams.get("mode") || "combined").toLowerCase();

  const requestedKeys = Array.from(
    new Set(
      rawStatuses
        .split(",")
        .map((s) => s.trim() as ExportStatusKey)
        .filter((s) => VALID_KEYS.has(s))
    )
  );

  if (requestedKeys.length === 0) {
    return NextResponse.json({ error: "Select at least one valid status" }, { status: 400 });
  }

  // Fetch ALL rows for this job in original row order (never paginated, zero API calls)
  const items = db
    .prepare(`
      SELECT row_number, customer_ref, customer_name, original_number, original_data_json,
             status, is_duplicate, format_valid, normalized_operator
      FROM verification_job_items
      WHERE job_id = ?
      ORDER BY row_number ASC
    `)
    .all(id) as unknown as JobExportItem[];

  // Separate Excel files by status -> ZIP when multiple statuses selected
  if (mode === "separate") {
    const keysToExport = requestedKeys.includes("ALL")
      ? (["SUCCESS", "FAILED", "PENDING", "INVALID", "DUPLICATE"] as ExportStatusKey[])
      : requestedKeys;

    const nonEmptyKeys = keysToExport.filter(
      (k) => items.some((it) => itemMatchesStatus(it, k))
    );

    if (nonEmptyKeys.length === 0) {
      return NextResponse.json(
        { error: "No records found matching the selected statuses" },
        { status: 404 }
      );
    }

    if (nonEmptyKeys.length === 1) {
      const onlyKey = nonEmptyKeys[0];
      const filtered = items.filter((it) => itemMatchesStatus(it, onlyKey));
      const buffer = await buildFourColumnWorkbookBuffer(filtered, onlyKey);
      return new Response(new Uint8Array(buffer), {
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="${EXPORT_FILENAMES[onlyKey]}"`,
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    const zipBuffer = await buildStatusWiseZipBuffer(items, nonEmptyKeys);
    return new Response(new Uint8Array(zipBuffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="NumberIQ-Status-Wise-Results.zip"',
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  // Combined Excel File (single or multi-status selection)
  const filteredItems = requestedKeys.includes("ALL")
    ? items
    : items.filter((it) => requestedKeys.some((k) => itemMatchesStatus(it, k)));

  if (filteredItems.length === 0) {
    return NextResponse.json(
      { error: "No records found matching the selected status" },
      { status: 404 }
    );
  }

  const filename =
    requestedKeys.length === 1
      ? EXPORT_FILENAMES[requestedKeys[0]]
      : "NumberIQ-Custom-Results.xlsx";

  const buffer = await buildFourColumnWorkbookBuffer(filteredItems, "Results");
  return new Response(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
