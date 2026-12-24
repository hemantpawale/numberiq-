import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { requireApiAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiAuth(PERMISSIONS.REPORTS_VIEW);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const db = getDb();
  const report = db
    .prepare("SELECT * FROM generated_reports WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;

  if (!report) {
    return NextResponse.json({ error: "Report not found" }, { status: 404 });
  }
  if (!isSuperAdmin(auth.user.role) && report.agency_id !== auth.user.agencyId) {
    return NextResponse.json({ error: "Access denied" }, { status: 403 });
  }

  const filePath = String(report.storage_path);
  if (!fs.existsSync(filePath)) {
    return NextResponse.json({ error: "Report file no longer exists on disk" }, { status: 404 });
  }

  const content = fs.readFileSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType =
    ext === ".xlsx"
      ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      : ext === ".csv"
        ? "text/csv; charset=utf-8"
        : "application/json";

  const downloadName = `${String(report.report_code)}${ext}`;

  return new Response(content, {
    headers: {
      "Content-Type": contentType,
      "Content-Disposition": `attachment; filename="${downloadName}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
