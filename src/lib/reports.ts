import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import { STORAGE_DIR, getDb, newId, nowIso } from "./db";
import { generateRefCode } from "./crypto";
import { sanitizeSpreadsheetCell } from "./phone";

export interface ExportRow {
  customerRef?: string | null;
  customerName?: string | null;
  originalNumber: string;
  normalizedNumber?: string | null;
  currentOperator?: string | null;
  rawOperator?: string | null;
  telecomCircle?: string | null;
  mnpStatus?: string | null;
  formatValid: boolean;
  status: string;
  errorReason?: string | null;
  providerName?: string | null;
  lookupMode?: string | null;
  verifiedAt?: string | null;
  processingMs?: number | null;
  extra?: Record<string, unknown>;
}

const REPORT_HEADERS = [
  "Customer Reference",
  "Customer Name",
  "Original Mobile Number",
  "Normalized Mobile Number",
  "Current Operator",
  "Raw Provider Operator",
  "Telecom Circle",
  "MNP Status",
  "Format Validity",
  "Verification Status",
  "Lookup Mode",
  "Error Reason",
  "API Provider",
  "Processing Time (ms)",
  "Verified Date",
  "Verified Time",
];

function splitDateTime(iso: string | null | undefined): { date: string; time: string } {
  if (!iso) return { date: "Not Available", time: "Not Available" };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { date: "Not Available", time: "Not Available" };
  return {
    date: d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
    time: d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true }),
  };
}

export async function generateReportFile(params: {
  name: string;
  reportType: string;
  format: "XLSX" | "CSV" | "JSON";
  rows: ExportRow[];
  agencyId?: string | null;
  createdById?: string | null;
  jobId?: string | null;
  filters?: Record<string, unknown>;
}): Promise<{
  id: string;
  reportCode: string;
  storagePath: string;
  sizeBytes: number;
  rowCount: number;
}> {
  const reportsDir = path.join(STORAGE_DIR, "reports");
  fs.mkdirSync(reportsDir, { recursive: true });

  const id = newId("rpt");
  const reportCode = generateRefCode("RPT");
  const ext = params.format.toLowerCase();
  const fileName = `${reportCode}.${ext}`;
  const storagePath = path.join(reportsDir, fileName);

  // Collect extra original columns from uploaded spreadsheet data if present
  const extraColsSet = new Set<string>();
  for (const r of params.rows) {
    if (r.extra) {
      for (const k of Object.keys(r.extra)) {
        extraColsSet.add(k);
      }
    }
  }
  const extraCols = Array.from(extraColsSet).slice(0, 20);

  if (params.format === "JSON") {
    const data = params.rows.map((r) => {
      const dt = splitDateTime(r.verifiedAt);
      return {
        customerRef: r.customerRef || "Not Available",
        customerName: r.customerName || "Not Available",
        originalNumber: r.originalNumber,
        normalizedNumber: r.normalizedNumber || "Not Available",
        currentOperator: r.currentOperator || "Not Available",
        rawOperator: r.rawOperator || "Not Available",
        telecomCircle: r.telecomCircle || "Not Available",
        mnpStatus: r.mnpStatus || "Not Available",
        formatValid: r.formatValid ? "Valid" : "Invalid",
        status: r.status,
        lookupMode: r.lookupMode || "DEMO",
        errorReason: r.errorReason || "",
        apiProvider: r.providerName || "Not Available",
        processingMs: r.processingMs ?? null,
        verifiedDate: dt.date,
        verifiedTime: dt.time,
        ...(r.extra || {}),
      };
    });
    fs.writeFileSync(storagePath, JSON.stringify({ reportCode, generatedAt: nowIso(), rows: data }, null, 2), "utf8");
  } else if (params.format === "CSV") {
    const headers = [...REPORT_HEADERS, ...extraCols];
    const escapeCsv = (val: unknown) => {
      const safe = sanitizeSpreadsheetCell(val);
      if (/[",\n\r]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    };
    const lines = [headers.map(escapeCsv).join(",")];
    for (const r of params.rows) {
      const dt = splitDateTime(r.verifiedAt);
      const base = [
        r.customerRef || "",
        r.customerName || "",
        r.originalNumber,
        r.normalizedNumber || "Not Available",
        r.currentOperator || "Not Available",
        r.rawOperator || "Not Available",
        r.telecomCircle || "Not Available",
        r.mnpStatus || "Not Available",
        r.formatValid ? "Valid" : "Invalid",
        r.status,
        r.lookupMode || "DEMO",
        r.errorReason || "",
        r.providerName || "Not Available",
        r.processingMs ?? "",
        dt.date,
        dt.time,
      ];
      const extras = extraCols.map((c) => r.extra?.[c] ?? "");
      lines.push([...base, ...extras].map(escapeCsv).join(","));
    }
    fs.writeFileSync(storagePath, "\uFEFF" + lines.join("\r\n"), "utf8");
  } else {
    const wb = new ExcelJS.Workbook();
    wb.creator = "NumberIQ - Mobile Number Intelligence";
    wb.created = new Date();
    const ws = wb.addWorksheet("Verification Results", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    const headers = [...REPORT_HEADERS, ...extraCols];
    const headerRow = ws.addRow(headers);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
    headerRow.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FF07192E" },
    };
    headerRow.height = 24;
    headerRow.alignment = { vertical: "middle", horizontal: "left" };

    for (const r of params.rows) {
      const dt = splitDateTime(r.verifiedAt);
      const rowValues = [
        sanitizeSpreadsheetCell(r.customerRef || ""),
        sanitizeSpreadsheetCell(r.customerName || ""),
        sanitizeSpreadsheetCell(r.originalNumber),
        sanitizeSpreadsheetCell(r.normalizedNumber || "Not Available"),
        sanitizeSpreadsheetCell(r.currentOperator || "Not Available"),
        sanitizeSpreadsheetCell(r.rawOperator || "Not Available"),
        sanitizeSpreadsheetCell(r.telecomCircle || "Not Available"),
        sanitizeSpreadsheetCell(r.mnpStatus || "Not Available"),
        r.formatValid ? "Valid" : "Invalid",
        r.status,
        r.lookupMode || "DEMO",
        sanitizeSpreadsheetCell(r.errorReason || ""),
        sanitizeSpreadsheetCell(r.providerName || "Not Available"),
        r.processingMs ?? "",
        dt.date,
        dt.time,
        ...extraCols.map((c) => sanitizeSpreadsheetCell(r.extra?.[c] ?? "")),
      ];
      ws.addRow(rowValues);
    }

    ws.columns.forEach((col, idx) => {
      col.width = idx === 2 || idx === 3 ? 22 : idx === 11 ? 30 : 18;
    });

    // Summary sheet
    const summaryWs = wb.addWorksheet("Summary");
    const total = params.rows.length;
    const succeeded = params.rows.filter((r) => ["SUCCESS", "CACHED"].includes(r.status)).length;
    const failed = params.rows.filter((r) => r.status === "FAILED").length;
    const invalid = params.rows.filter((r) => r.status === "INVALID").length;
    const duplicates = params.rows.filter((r) => r.status === "DUPLICATE").length;

    summaryWs.addRow(["NumberIQ Verification Report Summary"]).font = { bold: true, size: 14 };
    summaryWs.addRow(["Report Code", reportCode]);
    summaryWs.addRow(["Report Name", params.name]);
    summaryWs.addRow(["Generated At", new Date().toISOString()]);
    summaryWs.addRow([]);
    summaryWs.addRow(["Metric", "Count"]).font = { bold: true };
    summaryWs.addRow(["Total Records", total]);
    summaryWs.addRow(["Successful / Cached", succeeded]);
    summaryWs.addRow(["Failed", failed]);
    summaryWs.addRow(["Invalid Format", invalid]);
    summaryWs.addRow(["Duplicates", duplicates]);
    summaryWs.columns = [{ width: 28 }, { width: 24 }];

    await wb.xlsx.writeFile(storagePath);
  }

  const stat = fs.statSync(storagePath);
  const db = getDb();
  db.prepare(`
    INSERT INTO generated_reports (
      id, report_code, agency_id, created_by_id, job_id, name, report_type,
      format, filters_json, row_count, size_bytes, storage_path, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    reportCode,
    params.agencyId || null,
    params.createdById || null,
    params.jobId || null,
    params.name,
    params.reportType,
    params.format,
    params.filters ? JSON.stringify(params.filters) : null,
    params.rows.length,
    stat.size,
    storagePath,
    nowIso()
  );

  return {
    id,
    reportCode,
    storagePath,
    sizeBytes: stat.size,
    rowCount: params.rows.length,
  };
}

/**
 * Loads the exact original uploaded .xlsx workbook and updates Operator / City / State / Circle
 * cells IN-PLACE while keeping every original sheet, header, fill, font, border, and column
 * width completely untouched.
 */
export async function generateOriginalFormatExcelReport(params: {
  name: string;
  originalFilePath: string;
  items: {
    rowNumber: number;
    originalNumber: string;
    normalizedNumber: string | null;
    normalizedOperator: string | null;
    rawOperator: string | null;
    telecomCircle: string | null;
    status: string;
  }[];
  agencyId?: string | null;
  createdById?: string | null;
  jobId?: string | null;
}): Promise<{
  id: string;
  reportCode: string;
  storagePath: string;
  sizeBytes: number;
  rowCount: number;
} | null> {
  if (!fs.existsSync(params.originalFilePath)) return null;
  const ext = path.extname(params.originalFilePath).toLowerCase();
  if (ext !== ".xlsx") return null;

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(params.originalFilePath);
  const ws = wb.worksheets[0];
  if (!ws) return null;

  // Map normalized numbers (and row index fallback) to verified results
  const byNumber = new Map<string, (typeof params.items)[number]>();
  for (const it of params.items) {
    if (it.normalizedNumber) {
      byNumber.set(it.normalizedNumber, it);
    }
  }

  // Detect header columns in row 1 (case-insensitive)
  let mobileColIdx = -1;
  let operatorColIdx = -1;
  const circleStateCityCols: number[] = [];

  const headerRow = ws.getRow(1);
  headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const label = String(cell.text || cell.value || "").trim().toLowerCase();
    if (
      mobileColIdx === -1 &&
      /(mobile|phone|contact\s*no|contact\s*number|msisdn|number)/.test(label)
    ) {
      mobileColIdx = colNumber;
    }
    if (
      operatorColIdx === -1 &&
      /(operator|network|carrier|service\s*provider|telecom\s*operator)/.test(label)
    ) {
      operatorColIdx = colNumber;
    }
    if (/(city|state|circle|region|telecom\s*circle)/.test(label)) {
      circleStateCityCols.push(colNumber);
    }
  });

  // Update cells IN-PLACE without altering styles/fills/widths/borders
  let updatedCount = 0;
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    let matched: (typeof params.items)[number] | undefined;

    if (mobileColIdx > 0) {
      const cell = row.getCell(mobileColIdx);
      const rawVal =
        typeof cell.value === "number" && Number.isInteger(cell.value)
          ? cell.value.toFixed(0)
          : String(cell.text || cell.value || "");
      const digits = rawVal.replace(/\D/g, "");
      const norm10 =
        digits.length === 12 && digits.startsWith("91")
          ? digits.slice(2)
          : digits.length === 11 && digits.startsWith("0")
            ? digits.slice(1)
            : digits.length === 10
              ? digits
              : null;
      if (norm10) {
        matched = byNumber.get(norm10);
      }
    }

    if (!matched) {
      matched = params.items.find((it) => it.rowNumber === r - 1);
    }
    if (!matched || !["SUCCESS", "CACHED"].includes(matched.status)) continue;

    if (operatorColIdx > 0 && matched.normalizedOperator) {
      row.getCell(operatorColIdx).value = sanitizeSpreadsheetCell(
        matched.normalizedOperator
      );
    }

    if (circleStateCityCols.length > 0 && matched.telecomCircle) {
      for (const colIdx of circleStateCityCols) {
        row.getCell(colIdx).value = sanitizeSpreadsheetCell(
          matched.telecomCircle
        );
      }
    }

    row.commit();
    updatedCount += 1;
  }

  const reportsDir = path.join(STORAGE_DIR, "reports");
  fs.mkdirSync(reportsDir, { recursive: true });

  const id = newId("rpt");
  const reportCode = generateRefCode("ORG");
  const storagePath = path.join(reportsDir, `${reportCode}.xlsx`);
  await wb.xlsx.writeFile(storagePath);

  const stat = fs.statSync(storagePath);
  const db = getDb();
  db.prepare(`
    INSERT INTO generated_reports (
      id, report_code, agency_id, created_by_id, job_id, name, report_type,
      format, filters_json, row_count, size_bytes, storage_path, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'ORIGINAL_FORMAT_XLSX', 'XLSX', NULL, ?, ?, ?, ?)
  `).run(
    id,
    reportCode,
    params.agencyId || null,
    params.createdById || null,
    params.jobId || null,
    params.name,
    updatedCount,
    stat.size,
    storagePath,
    nowIso()
  );

  return {
    id,
    reportCode,
    storagePath,
    sizeBytes: stat.size,
    rowCount: updatedCount,
  };
}
