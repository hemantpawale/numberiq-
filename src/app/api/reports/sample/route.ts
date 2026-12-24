import ExcelJS from "exceljs";

export async function GET() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Contacts");
  const header = ws.addRow([
    "Customer ID",
    "Customer Name",
    "Mobile Number",
    "Alternate Number",
    "City",
  ]);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF07192E" },
  };
  ws.addRow(["CUST-1001", "Aarav Sharma", "+91 98765 43210", "", "Bengaluru"]);
  ws.addRow(["CUST-1002", "Priya Patel", "9123456789", "09811223344", "Mumbai"]);
  ws.addRow(["CUST-1003", "Rohan Verma", "09988776655", "", "New Delhi"]);
  ws.addRow(["CUST-1004", "Sneha Iyer", "8765432109", "", "Chennai"]);
  ws.addRow(["CUST-1005", "Invalid Sample", "12345", "", "Pune"]);
  ws.columns = [
    { width: 16 },
    { width: 22 },
    { width: 20 },
    { width: 20 },
    { width: 16 },
  ];

  const buffer = await wb.xlsx.writeBuffer();
  return new Response(buffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="NumberIQ-Sample-Template.xlsx"',
    },
  });
}
