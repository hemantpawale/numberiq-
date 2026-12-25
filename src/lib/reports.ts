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
  "Sr. No.",
  "Company Name",
  "Mobile No.",
  "Operator",
];

function extractFourCols(r: ExportRow, idx: number): [string, string, string, string] {
  const extra = r.extra || {};
  const findExtra = (patterns: RegExp[]) => {
    for (const [k, v] of Object.entries(extra)) {
      if (patterns.some((re) => re.test(k.trim()))) {
        const s = String(v ?? "").trim();
        if (s) return s;
      }
    }
    return "";
  };
  const srNo = findExtra([/^sr\.?\s*no\.?$/i, /^s\.?\s*no\.?$/i, /^serial/i]) || String(idx + 1);
  const company =
    findExtra([/company\s*name/i, /^company$/i, /organization/i, /business\s*name/i, /customer\s*name/i]) ||
    r.customerName ||
    "";
  const mobile =
    findExtra([/^mobile\s*no\.?$/i, /mobile\s*number/i, /^mobile$/i, /phone\s*number/i]) ||
    r.originalNumber ||
    "";
  const op = (r.currentOperator || "").trim() || "Unknown";
  return [
    sanitizeSpreadsheetCell(srNo),
    sanitizeSpreadsheetCell(company),
    /^[=@\t\r]/.test(mobile) ? `'${mobile}` : mobile,
    sanitizeSpreadsheetCell(op),
  ];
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

  if (params.format === "JSON") {
    const data = params.rows.map((r, idx) => {
      const [srNo, companyName, mobileNo, operator] = extractFourCols(r, idx);
      return {
        "Sr. No.": srNo,
        "Company Name": companyName,
        "Mobile No.": mobileNo,
        Operator: operator,
      };
    });
    fs.writeFileSync(storagePath, JSON.stringify({ reportCode, generatedAt: nowIso(), rows: data }, null, 2), "utf8");
  } else if (params.format === "CSV") {
    const escapeCsv = (val: unknown) => {
      const safe = String(val ?? "");
      if (/[",\n\r]/.test(safe)) {
        return `"${safe.replace(/"/g, '""')}"`;
      }
      return safe;
    };
    const lines = [REPORT_HEADERS.map(escapeCsv).join(",")];
    params.rows.forEach((r, idx) => {
      lines.push(extractFourCols(r, idx).map(escapeCsv).join(","));
    });
    fs.writeFileSync(storagePath, "\uFEFF" + lines.join("\r\n"), "utf8");
  } else {
    const wb = new ExcelJS.Workbook();
    wb.creator = "NumberIQ - Mobile Number Intelligence";
    wb.created = new Date();
    const ws = wb.addWorksheet("Verification Results", {
      views: [{ state: "frozen", ySplit: 1 }],
    });

    ws.columns = [
      { header: "Sr. No.", key: "srNo", width: 10 },
      { header: "Company Name", key: "companyName", width: 30 },
      { header: "Mobile No.", key: "mobileNo", width: 22 },
      { header: "Operator", key: "operator", width: 24 },
    ];
    const headerRow = ws.getRow(1);
    headerRow.height = 24;
    headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF07192E" },
      };
      cell.alignment = { vertical: "middle", horizontal: colNumber === 1 ? "center" : "left" };
    });

    ws.getColumn(3).numFmt = "@";

    params.rows.forEach((r, idx) => {
      const [srNo, companyName, mobileNo, operator] = extractFourCols(r, idx);
      const row = ws.addRow({ srNo, companyName, mobileNo, operator });
      row.height = 20;
      row.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
      row.getCell(2).alignment = { vertical: "middle", horizontal: "left" };
      const mobileCell = row.getCell(3);
      mobileCell.value = mobileNo;
      mobileCell.numFmt = "@";
      mobileCell.alignment = { vertical: "middle", horizontal: "left" };
      row.getCell(4).alignment = { vertical: "middle", horizontal: "left" };
    });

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
