import { NextResponse } from "next/server";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { requireApiAuth } from "@/lib/auth";
import { STORAGE_DIR, getDb, newId, nowIso } from "@/lib/db";
import { PERMISSIONS } from "@/lib/rbac";
import { detectMetaColumn, detectMobileColumns } from "@/lib/phone";

export async function POST(req: Request) {
  const auth = await requireApiAuth(PERMISSIONS.BULK_UPLOAD);
  if (!auth.ok) return auth.response;

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    if (!file) {
      return NextResponse.json({ error: "Please select a file to upload" }, { status: 400 });
    }

    const maxBytes = 25 * 1024 * 1024; // 25 MB limit
    if (file.size > maxBytes) {
      return NextResponse.json({ error: "File exceeds maximum allowed size of 25 MB" }, { status: 400 });
    }

    const originalName = file.name || "upload.csv";
    const ext = path.extname(originalName).toLowerCase();
    if (![".xlsx", ".xls", ".csv", ".txt"].includes(ext)) {
      return NextResponse.json(
        { error: "Unsupported file type. Upload XLSX, XLS, CSV, or TXT files." },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");

    const uploadsDir = path.join(STORAGE_DIR, "uploads");
    fs.mkdirSync(uploadsDir, { recursive: true });
    const fileId = newId("upl");
    const storedName = `${fileId}${ext}`;
    const storagePath = path.join(uploadsDir, storedName);
    fs.writeFileSync(storagePath, buffer);

    let sheetNames: string[] = [];
    const sheetsData: Record<string, { headers: string[]; rows: Record<string, string>[] }> = {};

    if (ext === ".xlsx" || ext === ".xls") {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);
      for (const ws of wb.worksheets) {
        if (ws.rowCount === 0) continue;
        sheetNames.push(ws.name);
        const headers: string[] = [];
        const headerRow = ws.getRow(1);
        headerRow.eachCell({ includeEmpty: false }, (cell, colNumber) => {
          const val = String(cell.text || cell.value || `Column ${colNumber}`).trim();
          headers[colNumber - 1] = val || `Column ${colNumber}`;
        });
        const cleanHeaders = headers.filter(Boolean);
        const rows: Record<string, string>[] = [];
        for (let r = 2; r <= Math.min(ws.rowCount, 100001); r += 1) {
          const row = ws.getRow(r);
          const obj: Record<string, string> = {};
          let hasAny = false;
          cleanHeaders.forEach((h, idx) => {
            const cell = row.getCell(idx + 1);
            let txt = "";
            if (cell.value !== null && cell.value !== undefined) {
              if (typeof cell.value === "number") {
                // Preserve integer phone numbers without scientific notation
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
        sheetsData[ws.name] = { headers: cleanHeaders, rows };
      }
    } else if (ext === ".csv") {
      const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
      const parsed = Papa.parse<Record<string, string>>(text, {
        header: true,
        skipEmptyLines: true,
      });
      const headers = parsed.meta.fields || [];
      sheetNames = ["CSV"];
      sheetsData["CSV"] = {
        headers,
        rows: parsed.data.map((row) => {
          const clean: Record<string, string> = {};
          for (const h of headers) {
            clean[h] = String(row[h] ?? "").trim();
          }
          return clean;
        }),
      };
    } else {
      // TXT: one number per line
      const text = buffer.toString("utf8");
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      sheetNames = ["TXT"];
      sheetsData["TXT"] = {
        headers: ["Mobile Number"],
        rows: lines.map((line) => ({ "Mobile Number": line })),
      };
    }

    if (sheetNames.length === 0) {
      return NextResponse.json({ error: "Uploaded file contains no readable data" }, { status: 400 });
    }

    const activeSheet = sheetNames[0];
    const activeData = sheetsData[activeSheet];
    const detectedMobileCols = detectMobileColumns(activeData.headers);
    const detectedNameCol = detectMetaColumn(activeData.headers, "name");
    const detectedRefCol = detectMetaColumn(activeData.headers, "ref");

    const db = getDb();
    db.prepare(`
      INSERT INTO uploaded_files (
        id, agency_id, uploaded_by_id, original_name, stored_name, mime_type,
        size_bytes, file_hash, sheet_names_json, detected_columns_json, total_rows, storage_path, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      fileId,
      auth.user.agencyId,
      auth.user.id,
      originalName,
      storedName,
      file.type || "application/octet-stream",
      file.size,
      fileHash,
      JSON.stringify(sheetNames),
      JSON.stringify({ mobile: detectedMobileCols, name: detectedNameCol, ref: detectedRefCol }),
      activeData.rows.length,
      storagePath,
      nowIso()
    );

    return NextResponse.json({
      fileId,
      originalName,
      sizeBytes: file.size,
      sheetNames,
      activeSheet,
      headers: activeData.headers,
      detectedMapping: {
        mobileColumns: detectedMobileCols.length > 0 ? [detectedMobileCols[0]] : [activeData.headers[0] || ""],
        nameColumn: detectedNameCol || "",
        refColumn: detectedRefCol || "",
      },
      totalRows: activeData.rows.length,
      previewRows: activeData.rows.slice(0, 10),
    });
  } catch (err) {
    console.error("[bulk_upload_error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? `Failed to parse file: ${err.message}` : "Failed to parse uploaded file" },
      { status: 500 }
    );
  }
}
