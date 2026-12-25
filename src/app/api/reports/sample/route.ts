import ExcelJS from "exceljs";

export async function GET() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Contacts");

  ws.columns = [
    { header: "Sr. No.", key: "srNo", width: 10 },
    { header: "Company Name", key: "companyName", width: 28 },
    { header: "Mobile Number", key: "mobileNumber", width: 22 },
    { header: "Operator", key: "operator", width: 22 },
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

  // Format Mobile Number column as Text to preserve original formatting
  ws.getColumn(3).numFmt = "@";

  const sampleRows = [
    { srNo: 1, companyName: "Sample Communications", mobileNumber: "919876543210", operator: "" },
    { srNo: 2, companyName: "Sample Enterprises", mobileNumber: "+91 98765 43210", operator: "" },
    { srNo: 3, companyName: "Apex Telecom", mobileNumber: "9123456789", operator: "" },
  ];

  for (const item of sampleRows) {
    const row = ws.addRow(item);
    row.height = 20;
    row.getCell(1).alignment = { vertical: "middle", horizontal: "center" };
    row.getCell(2).alignment = { vertical: "middle", horizontal: "left" };
    const mobileCell = row.getCell(3);
    mobileCell.value = item.mobileNumber;
    mobileCell.numFmt = "@";
    mobileCell.alignment = { vertical: "middle", horizontal: "left" };
    row.getCell(4).alignment = { vertical: "middle", horizontal: "left" };
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="NumberIQ-Sample-Template.xlsx"',
    },
  });
}
