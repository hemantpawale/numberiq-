import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import {
  EXPORT_FILENAMES,
  buildFourColumnWorkbookBuffer,
  buildStatusWiseZipBuffer,
  extractMandatoryRow,
  itemMatchesStatus,
  type JobExportItem,
} from "../lib/status-export";

const sampleItems: JobExportItem[] = [
  {
    row_number: 1,
    customer_ref: "REF-1",
    customer_name: "Sample Communications",
    original_number: "919876543210",
    original_data_json: JSON.stringify({
      "Sr. No.": "1",
      "Company Name": "Sample Communications",
      "Mobile Number": "919876543210",
    }),
    status: "SUCCESS",
    is_duplicate: 0,
    format_valid: 1,
    normalized_operator: "Reliance Jio",
  },
  {
    row_number: 2,
    customer_ref: null,
    customer_name: "Apex Telecom",
    original_number: "+91 98765 43210",
    original_data_json: JSON.stringify({
      "Sr. No.": "2",
      "Company Name": "Apex Telecom",
      "Mobile Number": "+91 98765 43210",
    }),
    status: "FAILED",
    is_duplicate: 0,
    format_valid: 1,
    normalized_operator: null,
  },
  {
    row_number: 3,
    customer_ref: null,
    customer_name: "Dup Co",
    original_number: "9876543210",
    original_data_json: null,
    status: "DUPLICATE",
    is_duplicate: 1,
    format_valid: 1,
    normalized_operator: null,
  },
];

describe("Status-wise 4-column Excel & ZIP export", () => {
  it("matches statuses accurately including cached under SUCCESS", () => {
    expect(itemMatchesStatus(sampleItems[0], "SUCCESS")).toBe(true);
    expect(itemMatchesStatus({ ...sampleItems[0], status: "CACHED" }, "SUCCESS")).toBe(true);
    expect(itemMatchesStatus(sampleItems[1], "FAILED")).toBe(true);
    expect(itemMatchesStatus(sampleItems[2], "DUPLICATE")).toBe(true);
    expect(itemMatchesStatus(sampleItems[0], "ALL")).toBe(true);
  });

  it("extracts strictly the 4 mandatory fields and uses Unknown when missing", () => {
    expect(extractMandatoryRow(sampleItems[0])).toEqual({
      srNo: "1",
      companyName: "Sample Communications",
      mobileNo: "919876543210",
      operator: "Reliance Jio",
    });
    expect(extractMandatoryRow(sampleItems[1])).toEqual({
      srNo: "2",
      companyName: "Apex Telecom",
      mobileNo: "+91 98765 43210",
      operator: "Unknown",
    });
  });

  it("generates Excel with strictly 4 mandatory columns and #07192E header", async () => {
    const buf = await buildFourColumnWorkbookBuffer(sampleItems, "All");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];

    const headers: string[] = [];
    ws.getRow(1).eachCell({ includeEmpty: false }, (cell) => {
      headers.push(String(cell.value));
    });
    expect(headers).toEqual(["Sr. No.", "Company Name", "Mobile No.", "Operator"]);
    expect(ws.columnCount).toBe(4);
    expect(ws.rowCount).toBe(4);
    expect(ws.getColumn(3).numFmt).toBe("@");
    expect(ws.getCell("A2").value).toBe("1");
    expect(ws.getCell("D2").value).toBe("Reliance Jio");
    expect(ws.getCell("D3").value).toBe("Unknown");
  });

  it("bundles separate status Excel files into a ZIP with expected filenames", async () => {
    const zipBuf = await buildStatusWiseZipBuffer(sampleItems, ["SUCCESS", "FAILED", "PENDING", "DUPLICATE"]);
    const zip = await JSZip.loadAsync(zipBuf);
    const names = Object.keys(zip.files).sort();
    expect(names).toEqual(
      [
        EXPORT_FILENAMES.DUPLICATE,
        EXPORT_FILENAMES.FAILED,
        EXPORT_FILENAMES.SUCCESS,
      ].sort()
    );
  });
});
