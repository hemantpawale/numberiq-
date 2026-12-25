import ExcelJS from "exceljs";
import JSZip from "jszip";
import { sanitizeSpreadsheetCell } from "./phone";

export type ExportStatusKey =
  | "ALL"
  | "SUCCESS"
  | "FAILED"
  | "PENDING"
  | "INVALID"
  | "DUPLICATE";

export interface JobExportItem {
  row_number: number;
  customer_ref: string | null;
  customer_name: string | null;
  original_number: string;
  original_data_json: string | null;
  status: string;
  is_duplicate: number;
  format_valid: number;
  normalized_operator: string | null;
}

export const EXPORT_FILENAMES: Record<ExportStatusKey, string> = {
  ALL: "NumberIQ-All-Records.xlsx",
  SUCCESS: "NumberIQ-Successful.xlsx",
  FAILED: "NumberIQ-Failed.xlsx",
  PENDING: "NumberIQ-Pending.xlsx",
  INVALID: "NumberIQ-Invalid.xlsx",
  DUPLICATE: "NumberIQ-Duplicates.xlsx",
};

export function itemMatchesStatus(item: JobExportItem, key: ExportStatusKey): boolean {
  const s = String(item.status || "").toUpperCase();
  switch (key) {
    case "ALL":
      return true;
    case "SUCCESS":
      return s === "SUCCESS" || s === "CACHED";
    case "FAILED":
      return s === "FAILED";
    case "PENDING":
      return s === "PENDING" && Boolean(item.format_valid) && !item.is_duplicate;
    case "INVALID":
      return s === "INVALID" || !item.format_valid;
    case "DUPLICATE":
      return s === "DUPLICATE" || Boolean(item.is_duplicate);
    default:
      return false;
  }
}

function parseOriginalRow(rawJson: string | null): Record<string, string> {
  if (!rawJson) return {};
  try {
    const parsed = JSON.parse(rawJson);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function pickOriginalValue(
  extra: Record<string, string>,
  patterns: RegExp[]
): string | null {
  for (const [k, v] of Object.entries(extra)) {
    if (patterns.some((re) => re.test(k.trim()))) {
      const s = String(v ?? "").trim();
      if (s) return s;
    }
  }
  return null;
}

export function extractMandatoryRow(item: JobExportItem): {
  srNo: string;
  companyName: string;
  mobileNo: string;
  operator: string;
} {
  const extra = parseOriginalRow(item.original_data_json);

  const srNo =
    pickOriginalValue(extra, [/^sr\.?\s*no\.?$/i, /^s\.?\s*no\.?$/i, /^serial/i, /^sl\.?\s*no\.?$/i]) ||
    String(item.row_number);

  const companyName =
    pickOriginalValue(extra, [/company\s*name/i, /^company$/i, /organization/i, /business\s*name/i, /customer\s*name/i, /full\s*name/i, /^name$/i]) ||
    item.customer_name ||
    "";

  const mobileNo =
    pickOriginalValue(extra, [/^mobile\s*no\.?$/i, /mobile\s*number/i, /^mobile$/i, /phone\s*number/i, /^phone$/i, /contact\s*number/i]) ||
    item.original_number ||
    "";

  const opClean = (item.normalized_operator || "").trim();
  const isSuccess = item.status === "SUCCESS" || item.status === "CACHED";
  const operator =
    isSuccess && opClean
      ? opClean
      : opClean.toLowerCase() === "unknown"
        ? "Unknown"
        : isSuccess
          ? "Unknown"
          : opClean || "Unknown";

  return {
    srNo: sanitizeSpreadsheetCell(srNo),
    companyName: sanitizeSpreadsheetCell(companyName),
    // Mobile No. column is explicitly formatted as Text ('@') in ExcelJS, so preserve literal +91 format
    mobileNo: /^[=@\t\r]/.test(mobileNo) ? `'${mobileNo}` : mobileNo,
    operator: sanitizeSpreadsheetCell(operator),
  };
}

/**
 * Generates an Excel workbook with STRICTLY these 4 columns in exact order:
 * 1. Sr. No.
 * 2. Company Name
 * 3. Mobile No.
 * 4. Operator
 */
export async function buildFourColumnWorkbookBuffer(
  items: JobExportItem[],
  sheetName = "Verification Results"
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "NumberIQ";
  wb.created = new Date();

  const ws = wb.addWorksheet(sheetName.slice(0, 31), {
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
    cell.alignment = {
      vertical: "middle",
      horizontal: colNumber === 1 ? "center" : "left",
    };
  });

  // Format Mobile No. column strictly as Text to preserve original format
  ws.getColumn(3).numFmt = "@";

  for (const item of items) {
    const mapped = extractMandatoryRow(item);
    const row = ws.addRow(mapped);
    row.height = 20;
    row.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
    row.getCell(2).alignment = { vertical: "middle", horizontal: "left" };
    const mobileCell = row.getCell(3);
    mobileCell.value = mapped.mobileNo;
    mobileCell.numFmt = "@";
    mobileCell.alignment = { vertical: "middle", horizontal: "left" };
    row.getCell(4).alignment = { vertical: "middle", horizontal: "left" };
  }

  const arrayBuffer = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

/**
 * Bundles multiple status-wise Excel files into a single ZIP buffer.
 */
export async function buildStatusWiseZipBuffer(
  items: JobExportItem[],
  statusKeys: ExportStatusKey[]
): Promise<Buffer> {
  const zip = new JSZip();

  for (const key of statusKeys) {
    const filtered = items.filter((it) => itemMatchesStatus(it, key));
    if (filtered.length === 0) continue;
    const filename = EXPORT_FILENAMES[key];
    const buf = await buildFourColumnWorkbookBuffer(filtered, key);
    zip.file(filename, buf);
  }

  const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return Buffer.from(zipBuf);
}

/**
 * Generates a UTF-8 CSV buffer with STRICTLY these 4 columns in exact order:
 * Sr. No., Company Name, Mobile No., Operator
 */
export function buildFourColumnCsvBuffer(items: JobExportItem[]): Buffer {
  const escapeCsv = (val: string) => {
    if (/[",\n\r]/.test(val)) {
      return `"${val.replace(/"/g, '""')}"`;
    }
    return val;
  };
  const lines = ["Sr. No.,Company Name,Mobile No.,Operator"];
  for (const item of items) {
    const m = extractMandatoryRow(item);
    lines.push([m.srNo, m.companyName, m.mobileNo, m.operator].map(escapeCsv).join(","));
  }
  return Buffer.from("\uFEFF" + lines.join("\r\n"), "utf8");
}

export async function buildStatusWiseCsvZipBuffer(
  items: JobExportItem[],
  statusKeys: ExportStatusKey[]
): Promise<Buffer> {
  const zip = new JSZip();
  for (const key of statusKeys) {
    const filtered = items.filter((it) => itemMatchesStatus(it, key));
    if (filtered.length === 0) continue;
    const csvName = EXPORT_FILENAMES[key].replace(/\.xlsx$/i, ".csv");
    zip.file(csvName, buildFourColumnCsvBuffer(filtered));
  }
  const zipBuf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
  return Buffer.from(zipBuf);
}
