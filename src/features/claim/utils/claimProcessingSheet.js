// Medical Claim Processing Sheet: the Excel / PDF a completed claim exports to.
// Layout follows Nyala's "Sample process sheet.xlsx" (title block, info block,
// employee/claimant table, Rejected Bill table, signatures).

const FONT = "Times New Roman";
const HEAD_FILL = "FFDDD9C4"; // Office "lt2" (EEECE1) darkened 10%, as in the sample
const REJECT_RED = "FFC0504D"; // Office accent2
const ACCOUNTING = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)';
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toDate(v) {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function ddmmyyyy(v) {
  const d = toDate(v);
  if (!d) return "";
  const p = (x) => String(x).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}

function monthYear(v) {
  const d = toDate(v);
  return d ? `${MONTHS[d.getMonth()]}  ${d.getFullYear()}` : "";
}

function money(v) {
  return num(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function clean(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

function isRejected(status) {
  return String(status || "").toUpperCase() === "REJECTED";
}

function rejectReason(obj, fallback) {
  return clean(obj?.remark || obj?.rejectionReason || obj?.rejectReason || obj?.reason || obj?.comment) || fallback;
}

/** Contract of the claim: the one matching contractUuid, else the one covering the service date. */
export function pickContract(contracts, claims) {
  const list = Array.isArray(contracts) ? contracts : contracts?.content || [];
  if (!list.length) return null;
  const first = claims?.[0] || {};
  const ids = [first.contractUuid, first.payerInstitutionContractUuid].filter(Boolean);
  const byId = list.find((c) => ids.includes(c.payerInstitutionContractUuid) || ids.includes(c.contractUuid) || ids.includes(c.uuid));
  if (byId) return byId;
  const served = toDate(first.providedDate);
  if (served) {
    const covering = list.find((c) => {
      const b = toDate(c.beginDate);
      const e = toDate(c.endDate);
      return b && e && b <= served && served <= e;
    });
    if (covering) return covering;
  }
  return list.length === 1 ? list[0] : null;
}

/**
 * Turn the claim's service rows into the sheet's data.
 * opts: { institutionName, providerName, contract, claimNo, expenseType, claimDate }
 */
export function buildProcessingSheet(claims = [], opts = {}) {
  const rows = Array.isArray(claims) ? claims : [];
  const first = rows[0] || {};
  const accepted = [];
  const rejected = [];

  for (const r of rows) {
    const employee = clean(r.insuredName) || "-";
    const dependant = clean(r.dependantName);
    const claimant =
      dependant && dependant !== "N/A" && (r.personType || "").toUpperCase() !== "INSURED" ? dependant : employee;
    const items = Array.isArray(r.providedItemResponses) ? r.providedItemResponses : [];
    const amount = num(r.amount);

    if (isRejected(r.serviceClaimStatus)) {
      rejected.push({ name: claimant, amount, reason: rejectReason(r, "Rejected") });
      continue;
    }

    const rejectedItems = items.filter((it) => isRejected(it.itemClaimStatus));
    const rejectedSum = rejectedItems.reduce((s, it) => s + num(it.totalPrice), 0);
    for (const it of rejectedItems) {
      rejected.push({
        name: claimant,
        amount: num(it.totalPrice),
        reason: rejectReason(it, clean(it.itemName) ? `${clean(it.itemName)} not covered` : "Rejected"),
      });
    }

    const net = r.claimableAmount != null ? num(r.claimableAmount) : Math.max(0, amount - rejectedSum);
    accepted.push({ employee, claimant, amount, net, remark: "Standard" });
  }

  const contract = opts.contract || null;
  const period =
    contract?.beginDate || contract?.endDate
      ? `${ddmmyyyy(contract.beginDate)} - ${ddmmyyyy(contract.endDate)}`
      : "";
  const requested = rows.reduce((s, r) => s + num(r.amount), 0);
  const monthSource = opts.claimDate || first.claimFromDate || first.providedDate;

  return {
    info: [
      ["INSURED COMPANY", clean(opts.institutionName || first.institutionName)],
      ["PERIOD OF INSURANCE", period],
      ["SERVICE PROVIDER ", clean(opts.providerName || first.providerName).toUpperCase()],
      ["MONTH", monthYear(monthSource)],
      ["EXPENSE TYPE", opts.expenseType || "Credit"],
      ["BRANCH", "Life & Health"],
      ["POLICY NO.", clean(contract?.policyNumber)],
      ["CLAIM NO.", clean(opts.claimNo)],
      ["REF./INV. NO.", ""],
      ["AMOUNT REQUESTED", `Birr ${requested ? money(requested) : ""}`.trimEnd() + " "],
    ],
    accepted,
    rejected,
    totals: {
      amount: accepted.reduce((s, x) => s + x.amount, 0),
      net: accepted.reduce((s, x) => s + x.net, 0),
      rejected: rejected.reduce((s, x) => s + x.amount, 0),
    },
  };
}

function download(data, filename, type) {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ─────────────────────────────── Excel ─────────────────────────────── */

export async function exportProcessingSheetExcel(sheet, fileName = "Claim_Processing_Sheet", { returnBuffer = false } = {}) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [{ width: 28.6 }, { width: 23.3 }, { width: 17.7 }, { width: 14 }, { width: 12.3 }, { width: 9.1 }];

  const thin = { style: "thin", color: { argb: "FF000000" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const font = (size, bold = false, color) => ({ name: FONT, size, bold, ...(color ? { color: { argb: color } } : {}) });
  const headFill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD_FILL } };

  // Title block (rows 3-5)
  ["NYALA INSURANCE S.CO.", "LIFE AND HEALTH SERVICE CENTER", "MEDICAL CLAIM PROCESSING SHEET"].forEach((t, i) => {
    const row = ws.getRow(3 + i);
    row.height = 16.5;
    const c = row.getCell(1);
    c.value = t;
    c.font = font(11, true);
    c.alignment = { vertical: "middle" };
  });

  // Info block (rows 6-15)
  sheet.info.forEach(([label, value], i) => {
    const row = ws.getRow(6 + i);
    if (i >= 5) row.height = 15.75;
    const a = row.getCell(1);
    a.value = label;
    a.font = font(11, true);
    a.alignment = { vertical: "middle", ...(label.startsWith("REF") ? { horizontal: "left" } : {}) };
    const b = row.getCell(2);
    b.value = `: ${value}`;
    b.font = font(11, true);
    b.alignment = { horizontal: "left", vertical: "middle" };
  });

  // Main table header (row 17)
  let r = 17;
  const head = ws.getRow(r);
  head.height = 15.75;
  ["Name of Employee", "Name of Claimant", "Amount", "Net Amt", "Remark"].forEach((t, i) => {
    const c = head.getCell(i + 1);
    c.value = t;
    c.font = font(12, true);
    c.fill = headFill;
    c.border = box;
    c.alignment = { horizontal: i < 2 ? "left" : "center" };
  });

  const firstData = r + 1;
  const rows = sheet.accepted.length ? sheet.accepted : [null];
  for (const x of rows) {
    r += 1;
    const row = ws.getRow(r);
    row.height = 15.75;
    const vals = x ? [x.employee, x.claimant, x.amount, x.net, x.remark] : ["", "", null, null, ""];
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      c.font = font(12);
      c.border = box;
      if (i === 2 || i === 3) c.numFmt = ACCOUNTING;
      if (i >= 3) c.alignment = { horizontal: "center" };
    });
  }
  const lastData = r;

  // Total row
  r += 1;
  ws.mergeCells(r, 1, r, 2);
  const tot = ws.getRow(r);
  tot.height = 15.75;
  tot.getCell(1).value = "      Total";
  tot.getCell(1).font = font(12, true);
  tot.getCell(1).alignment = { horizontal: "center" };
  tot.getCell(3).value = { formula: `SUM(C${firstData}:C${lastData})`, result: sheet.totals.amount };
  tot.getCell(4).value = { formula: `SUM(D${firstData}:D${lastData})`, result: sheet.totals.net };
  for (let i = 1; i <= 5; i++) {
    const c = tot.getCell(i);
    c.border = box;
    if (i >= 3) {
      c.font = font(12, true);
      if (i <= 4) c.numFmt = ACCOUNTING;
    }
  }

  // Rejected Bill
  r += 2;
  const rb = ws.getRow(r);
  rb.height = 16.5;
  rb.getCell(1).value = "Rejected Bill";
  rb.getCell(1).font = font(12, true, REJECT_RED);
  rb.getCell(1).alignment = { horizontal: "left", vertical: "middle" };

  r += 1;
  ws.mergeCells(r, 3, r, 4);
  const rh = ws.getRow(r);
  rh.height = 15.75;
  [["Name ", 1], ["Amount", 2], ["Reason", 3]].forEach(([t, col]) => {
    const c = rh.getCell(col);
    c.value = t;
    c.font = font(12, true);
    c.fill = headFill;
    c.alignment = { horizontal: "center", vertical: "middle" };
  });
  for (let i = 1; i <= 4; i++) rh.getCell(i).border = box;

  const firstRej = r + 1;
  const rejRows = sheet.rejected.length ? sheet.rejected : [null, null];
  for (const x of rejRows) {
    r += 1;
    ws.mergeCells(r, 3, r, 4);
    const row = ws.getRow(r);
    row.height = 15.75;
    row.getCell(1).value = x ? x.name : "";
    row.getCell(2).value = x ? x.amount : null;
    row.getCell(2).numFmt = ACCOUNTING;
    row.getCell(3).value = x ? x.reason : "";
    row.getCell(3).alignment = { wrapText: true, vertical: "top" };
    for (let i = 1; i <= 4; i++) {
      row.getCell(i).font = font(12);
      row.getCell(i).border = box;
    }
  }
  const lastRej = r;

  r += 1;
  ws.mergeCells(r, 3, r, 4);
  const rt = ws.getRow(r);
  rt.height = 16.5;
  rt.getCell(1).value = "      Total";
  rt.getCell(1).font = font(12, true);
  rt.getCell(1).alignment = { horizontal: "center" };
  rt.getCell(2).value = { formula: `SUM(B${firstRej}:B${lastRej})`, result: sheet.totals.rejected };
  rt.getCell(2).numFmt = ACCOUNTING;
  rt.getCell(2).font = font(12, true);
  for (let i = 1; i <= 4; i++) rt.getCell(i).border = box;

  // Signatures
  r += 2;
  const sig = [
    ["Prepared By : ", "Checked By : ", "Approved By : LHM"],
    ["Signature:_______________________", "Signature:_____________________", "Signature:___________________"],
    ["Date: __________________________", "Date: ______________________", "Date: ______________________"],
  ];
  sig.forEach((line, i) => {
    const row = ws.getRow(r + i);
    line.forEach((t, j) => {
      const c = row.getCell(j + 1);
      c.value = t;
      c.font = font(10, true);
      c.alignment = { horizontal: "left" };
    });
  });

  ws.pageSetup.printArea = `A1:E${r + 2}`;

  const buffer = await wb.xlsx.writeBuffer();
  if (returnBuffer) return buffer;
  download(buffer, `${fileName}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}

/* ─────────────────────────────── PDF ─────────────────────────────── */

export async function exportProcessingSheetPdf(sheet, fileName = "Claim_Processing_Sheet", { returnDoc = false } = {}) {
  const [pdfMod, tableMod] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const jsPDF = pdfMod.jsPDF || pdfMod.default;
  const autoTable = tableMod.autoTable || tableMod.default;
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  const left = 40;
  const width = doc.internal.pageSize.getWidth() - left * 2;
  // Column widths in the sample's proportions (A..E)
  const units = [28.6, 23.3, 17.7, 14, 12.3];
  const total = units.reduce((a, b) => a + b, 0);
  const colW = units.map((u) => (u / total) * width);
  const headFill = [221, 217, 196];
  const line = { lineColor: [0, 0, 0], lineWidth: 0.6 };

  let y = 46;
  doc.setFont("times", "bold");
  doc.setFontSize(11);
  ["NYALA INSURANCE S.CO.", "LIFE AND HEALTH SERVICE CENTER", "MEDICAL CLAIM PROCESSING SHEET"].forEach((t) => {
    doc.text(t, left, y);
    y += 15;
  });

  for (const [label, value] of sheet.info) {
    doc.text(label, left, y);
    doc.text(`: ${value}`, left + colW[0], y);
    y += 15;
  }
  y += 6;

  const common = {
    theme: "grid",
    margin: { left, right: left },
    styles: { font: "times", fontSize: 10.5, textColor: [0, 0, 0], cellPadding: 3, ...line },
    headStyles: { fillColor: headFill, textColor: [0, 0, 0], fontStyle: "bold", fontSize: 11, ...line },
  };

  const body = (sheet.accepted.length ? sheet.accepted : [null]).map((x) =>
    x ? [x.employee, x.claimant, money(x.amount), money(x.net), x.remark] : ["", "", "", "", ""]
  );
  autoTable(doc, {
    ...common,
    startY: y,
    head: [[
      { content: "Name of Employee", styles: { halign: "left" } },
      { content: "Name of Claimant", styles: { halign: "left" } },
      { content: "Amount", styles: { halign: "center" } },
      { content: "Net Amt", styles: { halign: "center" } },
      { content: "Remark", styles: { halign: "center" } },
    ]],
    body,
    foot: [[
      { content: "Total", colSpan: 2, styles: { halign: "center" } },
      { content: money(sheet.totals.amount), styles: { halign: "right" } },
      { content: money(sheet.totals.net), styles: { halign: "right" } },
      "",
    ]],
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold", fontSize: 11, ...line },
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: colW[0] },
      1: { cellWidth: colW[1] },
      2: { cellWidth: colW[2], halign: "right" },
      3: { cellWidth: colW[3], halign: "right" },
      4: { cellWidth: colW[4], halign: "center" },
    },
  });
  y = doc.lastAutoTable.finalY + 22;

  if (y > doc.internal.pageSize.getHeight() - 160) {
    doc.addPage();
    y = 46;
  }
  doc.setFont("times", "bold");
  doc.setFontSize(12);
  doc.setTextColor(192, 80, 77);
  doc.text("Rejected Bill", left, y);
  doc.setTextColor(0, 0, 0);
  y += 6;

  const rejBody = (sheet.rejected.length ? sheet.rejected : [null, null]).map((x) =>
    x ? [x.name, money(x.amount), x.reason] : ["", "", ""]
  );
  autoTable(doc, {
    ...common,
    startY: y,
    tableWidth: colW[0] + colW[1] + colW[2] + colW[3],
    head: [[
      { content: "Name", styles: { halign: "center" } },
      { content: "Amount", styles: { halign: "center" } },
      { content: "Reason", styles: { halign: "center" } },
    ]],
    body: rejBody,
    foot: [[
      { content: "Total", styles: { halign: "center" } },
      { content: money(sheet.totals.rejected), styles: { halign: "right" } },
      "",
    ]],
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold", fontSize: 11, ...line },
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: colW[0] },
      1: { cellWidth: colW[1], halign: "right" },
      2: { cellWidth: colW[2] + colW[3] },
    },
  });
  y = doc.lastAutoTable.finalY + 30;

  if (y > doc.internal.pageSize.getHeight() - 70) {
    doc.addPage();
    y = 60;
  }
  doc.setFont("times", "bold");
  doc.setFontSize(10);
  const sigX = [left, left + colW[0], left + colW[0] + colW[1]];
  [
    ["Prepared By : ", "Checked By : ", "Approved By : LHM"],
    ["Signature:__________________", "Signature:______________", "Signature:__________________"],
    ["Date: ______________________", "Date: _________________", "Date: ______________________"],
  ].forEach((lineTexts, i) => {
    lineTexts.forEach((t, j) => doc.text(t, sigX[j], y + i * 16));
  });

  if (returnDoc) return doc;
  doc.save(`${fileName}.pdf`);
}
