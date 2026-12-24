import ExcelJS from "exceljs";

export async function GET() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Contacts");
  const header = ws.addRow([
    "Sr. No",
    "Company Name",
    "Mobile Number",
    "Operator",
    "City",
    "State",
  ]);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF07192E" },
  };
  ws.addRow([1, "Anv communications", "919096878708", "", "", ""]);
  ws.addRow([2, "Sample Enterprises", "+91 98765 43210", "", "", ""]);
  ws.addRow([3, "Apex Telecom", "9123456789", "", "", ""]);
  ws.columns = [
    { width: 10 },
    { width: 24 },
    { width: 18 },
    { width: 20 },
    { width: 22 },
    { width: 22 },
  ];

  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="NumberIQ-Sample-Template.xlsx"',
    },
  });
}
