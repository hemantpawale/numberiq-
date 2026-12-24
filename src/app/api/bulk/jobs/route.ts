import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { z } from "zod";
import { requireApiAuth } from "@/lib/auth";
import { createNotification, getDb, newId, nowIso, writeAuditLog } from "@/lib/db";
import { generateRefCode } from "@/lib/crypto";
import { normalizeIndianMobile } from "@/lib/phone";
import { PERMISSIONS, isSuperAdmin } from "@/lib/rbac";
import { getActiveDatayugeConfig } from "@/lib/verification-service";
import { startJobProcessing } from "@/lib/job-runner";

const createJobSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  fileId: z.string().optional(),
  sheetName: z.string().optional(),
  mobileColumns: z.array(z.string()).optional(),
  nameColumn: z.string().optional(),
  refColumn: z.string().optional(),
  manualNumbers: z.string().optional(),
  concurrency: z.number().int().min(1).max(10).optional(),
  approvedBudget: z.number().int().min(0).max(500000).optional(),
  forceRefresh: z.boolean().optional(),
  previewOnly: z.boolean().optional(),
});

async function loadRowsFromFile(filePath: string, sheetName?: string): Promise<Record<string, string>[]> {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".xlsx" || ext === ".xls") {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(filePath);
    const ws = sheetName ? wb.getWorksheet(sheetName) : wb.worksheets[0];
    if (!ws) return [];
    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
      headers[colNumber - 1] = String(cell.text || cell.value || `Column ${colNumber}`).trim();
    });
    const cleanHeaders = headers.filter(Boolean);
    const rows: Record<string, string>[] = [];
    for (let r = 2; r <= ws.rowCount; r += 1) {
      const row = ws.getRow(r);
      const obj: Record<string, string> = {};
      let hasAny = false;
      cleanHeaders.forEach((h, idx) => {
        const cell = row.getCell(idx + 1);
        let txt = "";
        if (cell.value !== null && cell.value !== undefined) {
          if (typeof cell.value === "number") {
            txt = Number.isInteger(cell.value) ? cell.value.toFixed(0) : String(cell.value);
          } else if (typeof cell.value === "object" && "text" in cell.value) {
            txt = String((cell.value as { text: unknown }).text ?? "");
          } else {
            txt = String(cell.text || cell.value);
          }
        }
        const trimmed = txt.trim();
        if (trimmed) hasAny = true;
        obj[h] = trimmed;
      });
      if (hasAny) rows.push(obj);
    }
    return rows;
  }

  if (ext === ".csv") {
    const text = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
    const parsed = Papa.parse<Record<string, string>>(text, {
      header: true,
      skipEmptyLines: true,
    });
    return parsed.data;
  }

  const text = fs.readFileSync(filePath, "utf8");
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => ({ "Mobile Number": line }));
}

export async function GET() {
  const auth = await requireApiAuth(PERMISSIONS.HISTORY_VIEW);
  if (!auth.ok) return auth.response;

  const db = getDb();
  const scopeAll = isSuperAdmin(auth.user.role);
  const rows = scopeAll
    ? db.prepare("SELECT * FROM verification_jobs ORDER BY created_at DESC LIMIT 100").all()
    : db
        .prepare("SELECT * FROM verification_jobs WHERE agency_id = ? ORDER BY created_at DESC LIMIT 100")
        .all(auth.user.agencyId || "__none__");

  return NextResponse.json({ jobs: rows });
}

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.BULK_UPLOAD);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const parsed = createJobSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid job payload" },
        { status: 400 }
      );
    }

    const db = getDb();
    const cfg = getActiveDatayugeConfig();
    const data = parsed.data;

    let rawItems: {
      customerRef: string | null;
      customerName: string | null;
      originalNumber: string;
      extra: Record<string, string>;
    }[] = [];

    if (data.manualNumbers && data.manualNumbers.trim()) {
      const lines = data.manualNumbers
        .split(/[\r\n,;]+/)
        .map((l) => l.trim())
        .filter(Boolean);
      rawItems = lines.map((line) => ({
        customerRef: null,
        customerName: null,
        originalNumber: line,
        extra: {},
      }));
    } else if (data.fileId) {
      const fileRec = db
        .prepare("SELECT * FROM uploaded_files WHERE id = ?")
        .get(data.fileId) as Record<string, unknown> | undefined;
      if (!fileRec) {
        return NextResponse.json({ error: "Uploaded file not found" }, { status: 404 });
      }
      const rows = await loadRowsFromFile(String(fileRec.storage_path), data.sheetName);
      const mobileCols =
        data.mobileColumns && data.mobileColumns.length > 0
          ? data.mobileColumns.filter(Boolean)
          : rows[0]
            ? [Object.keys(rows[0])[0]]
            : [];

      for (const r of rows) {
        const custName = data.nameColumn ? String(r[data.nameColumn] || "").trim() || null : null;
        const custRef = data.refColumn ? String(r[data.refColumn] || "").trim() || null : null;
        for (const col of mobileCols) {
          const val = String(r[col] ?? "").trim();
          rawItems.push({
            customerRef: custRef,
            customerName: custName,
            originalNumber: val,
            extra: r,
          });
        }
      }
    } else {
      return NextResponse.json(
        { error: "Provide an uploaded file or paste mobile numbers" },
        { status: 400 }
      );
    }

    if (rawItems.length === 0) {
      return NextResponse.json({ error: "No mobile numbers found to verify" }, { status: 400 });
    }

    // Data cleaning: normalize, detect invalid, empty, duplicates, and previously cached
    const seenNormalized = new Set<string>();
    let validCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;
    let emptyCount = 0;
    let cachedCount = 0;
    let uniqueToLookup = 0;

    const expectedMode = cfg.demoMode ? "DEMO" : "LIVE";
    const freshStmt = db.prepare(`
      SELECT id FROM verification_results
      WHERE normalized_number = ? AND status = 'SUCCESS' AND lookup_mode = ? AND fresh_until > ?
      LIMIT 1
    `);
    const now = nowIso();

    const preparedItems = rawItems.map((it, idx) => {
      const norm = normalizeIndianMobile(it.originalNumber);
      if (norm.isEmpty) {
        emptyCount += 1;
        return {
          rowNumber: idx + 1,
          ...it,
          normalizedNumber: null,
          formatValid: false,
          isDuplicate: false,
          isEmpty: true,
          isCached: false,
          status: "INVALID",
          errorReason: "Empty mobile number",
        };
      }
      if (!norm.isValid || !norm.normalized) {
        invalidCount += 1;
        return {
          rowNumber: idx + 1,
          ...it,
          normalizedNumber: null,
          formatValid: false,
          isDuplicate: false,
          isEmpty: false,
          isCached: false,
          status: "INVALID",
          errorReason: norm.error || "Invalid Indian mobile number",
        };
      }
      validCount += 1;
      if (seenNormalized.has(norm.normalized)) {
        duplicateCount += 1;
        return {
          rowNumber: idx + 1,
          ...it,
          normalizedNumber: norm.normalized,
          formatValid: true,
          isDuplicate: true,
          isEmpty: false,
          isCached: false,
          status: "DUPLICATE",
          errorReason: "Duplicate mobile number in this batch",
        };
      }
      seenNormalized.add(norm.normalized);

      const hasCached = !data.forceRefresh && Boolean(freshStmt.get(norm.normalized, expectedMode, now));
      if (hasCached) {
        cachedCount += 1;
      } else {
        uniqueToLookup += 1;
      }

      return {
        rowNumber: idx + 1,
        ...it,
        normalizedNumber: norm.normalized,
        formatValid: true,
        isDuplicate: false,
        isEmpty: false,
        isCached: hasCached,
        status: "PENDING",
        errorReason: null,
      };
    });

    const summary = {
      totalRecords: rawItems.length,
      validRecords: validCount,
      invalidRecords: invalidCount,
      duplicateRecords: duplicateCount,
      emptyRecords: emptyCount,
      cachedRecords: cachedCount,
      uniqueToLookup,
      estimatedMode: expectedMode,
    };

    if (data.previewOnly) {
      return NextResponse.json({ summary });
    }

    const jobId = newId("job");
    const jobCode = generateRefCode("JOB");
    const ts = nowIso();
    const jobName = data.name?.trim() || `Bulk Verification ${jobCode}`;
    const pendingCount = preparedItems.filter((p) => p.status === "PENDING").length;

    db.prepare(`
      INSERT INTO verification_jobs (
        id, job_code, name, agency_id, created_by_id, uploaded_file_id,
        source_type, status, lookup_mode, approved_budget, total_records,
        valid_records, invalid_records, duplicate_records, empty_records,
        cached_records, unique_to_lookup, processed_records, success_records,
        failed_records, pending_records, column_mapping_json, concurrency,
        retry_limit, force_refresh, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUEUED', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      jobId,
      jobCode,
      jobName,
      auth.user.agencyId,
      auth.user.id,
      data.fileId || null,
      data.manualNumbers ? "MANUAL_PASTE" : "UPLOAD",
      expectedMode,
      data.approvedBudget ?? uniqueToLookup,
      summary.totalRecords,
      summary.validRecords,
      summary.invalidRecords,
      summary.duplicateRecords,
      summary.emptyRecords,
      summary.cachedRecords,
      summary.uniqueToLookup,
      pendingCount,
      JSON.stringify({
        mobileColumns: data.mobileColumns || [],
        nameColumn: data.nameColumn || null,
        refColumn: data.refColumn || null,
      }),
      Math.min(data.concurrency || cfg.maxConcurrency || 3, 10),
      cfg.retryLimit,
      data.forceRefresh ? 1 : 0,
      ts,
      ts
    );

    const insertItem = db.prepare(`
      INSERT INTO verification_job_items (
        id, job_id, row_number, customer_ref, customer_name, original_number,
        normalized_number, original_data_json, format_valid, is_duplicate,
        is_empty, is_cached, status, lookup_mode, error_reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    db.exec("BEGIN TRANSACTION;");
    try {
      for (const it of preparedItems) {
        insertItem.run(
          newId("itm"),
          jobId,
          it.rowNumber,
          it.customerRef,
          it.customerName,
          it.originalNumber,
          it.normalizedNumber,
          Object.keys(it.extra).length > 0 ? JSON.stringify(it.extra) : null,
          it.formatValid ? 1 : 0,
          it.isDuplicate ? 1 : 0,
          it.isEmpty ? 1 : 0,
          it.isCached ? 1 : 0,
          it.status,
          expectedMode,
          it.errorReason,
          ts,
          ts
        );
      }
      db.exec("COMMIT;");
    } catch (txErr) {
      db.exec("ROLLBACK;");
      throw txErr;
    }

    createNotification({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      type: "INFO",
      category: "BULK_JOB",
      title: "Verification Job Started",
      message: `Job ${jobCode} started with ${pendingCount} valid unique numbers to process (${summary.invalidRecords} invalid, ${summary.duplicateRecords} duplicates skipped).`,
      linkUrl: `/jobs`,
    });

    writeAuditLog({
      userId: auth.user.id,
      agencyId: auth.user.agencyId,
      action: "BULK_JOB_CREATED",
      resourceType: "VERIFICATION_JOB",
      resourceId: jobId,
      details: summary,
    });

    // Trigger asynchronous background processing immediately
    startJobProcessing(jobId);

    return NextResponse.json({
      jobId,
      jobCode,
      name: jobName,
      status: "QUEUED",
      summary,
    }, { status: 201 });
  } catch (err) {
    console.error("[create_job_error]", err);
    return NextResponse.json({ error: "Failed to create verification job" }, { status: 500 });
  }
}
