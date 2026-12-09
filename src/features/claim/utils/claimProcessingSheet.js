// Medical Claim Processing Sheet: the Excel / PDF / printout a completed claim exports to.
// Layout follows Nyala's signed processing sheet: title block, info block,
// employee/claimant table (employee and claimant merged over their rows), TOTAL,
// "Rejected bills", and the Prepared / Checked / Approved block.
//
// Flow: buildProcessingSheet(claims, opts) -> the user can edit the sheet
// (rejected bills, remarks, ref./inv. no., names) -> export/print, which work out
// the info block and totals from the sheet as it is then.

const FONT = "Times New Roman";
const HEAD_FILL = "FFDDD9C4"; // Office "lt2" (EEECE1) darkened 10%, as in the sample sheet
const ACCOUNTING = '_(* #,##0.00_);_(* \\(#,##0.00\\);_(* "-"??_);_(@_)';
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const SIGNATURE_LINE = "____________";

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function toDate(v) {
  if (!v) return null;
  if (Array.isArray(v)) {
    const [y, m, d] = v;
    return y && m && d ? new Date(y, m - 1, d) : null;
  }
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
  return d ? `${MONTHS[d.getMonth()]}, ${d.getFullYear()}` : "";
}

export function money(v) {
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
export function pickContract(contracts, claims, wanted = {}) {
  const list = Array.isArray(contracts) ? contracts : contracts?.content || [];
  if (!list.length) return null;
  if (wanted.policyNumber) {
    const byPolicy = list.find((c) => clean(c.policyNumber) === clean(wanted.policyNumber));
    if (byPolicy) return byPolicy;
  }
  const first = claims?.[0] || {};
  const ids = [wanted.contractUuid, first.contractUuid, first.payerInstitutionContractUuid].filter(Boolean);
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

/** "Abebe Kebede Alemu" -> "Abebe K." (how the sheet names the preparer) */
export function shortPersonName(user) {
  const first = clean(user?.firstName);
  const father = clean(user?.fatherName);
  if (!first) return "";
  return father ? `${first} ${father[0].toUpperCase()}.` : first;
}

function remarkOf(row, items) {
  const fromItems = items.map((it) => clean(it?.packageName || it?.benefitName)).find(Boolean);
  const name = fromItems || clean(row?.packageName || row?.benefitName);
  return name || "standard";
}

/**
 * The editable sheet built from the claim's service rows.
 * opts: { institutionName, providerName, contract, claimNo, expenseType, claimDate, preparedBy }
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
    const billed = num(r.amount);

    if (isRejected(r.serviceClaimStatus)) {
      rejected.push({ name: claimant, amount: billed, reason: rejectReason(r, "Rejected") });
      continue;
    }

    // Rejected lines go to "Rejected bills"; the row keeps what was accepted
    const rejectedItems = items.filter((it) => isRejected(it.itemClaimStatus));
    const rejectedSum = rejectedItems.reduce((s, it) => s + num(it.totalPrice), 0);
    for (const it of rejectedItems) {
      rejected.push({
        name: claimant,
        amount: num(it.totalPrice),
        reason: rejectReason(it, clean(it.itemName) ? `${clean(it.itemName)} not covered` : "Rejected"),
      });
    }

    const amount = Math.max(0, billed - rejectedSum);
    const net = r.claimableAmount != null ? Math.min(num(r.claimableAmount), amount || num(r.claimableAmount)) : amount;
    accepted.push({ employee, claimant, amount, net, remark: remarkOf(r, items.filter((it) => !isRejected(it.itemClaimStatus))) });
  }

  // Keep each employee's (and claimant's) rows together so they can be merged
  const order = new Map();
  accepted.forEach((x) => order.has(x.employee) || order.set(x.employee, order.size));
  accepted.sort((a, b) => order.get(a.employee) - order.get(b.employee) || a.claimant.localeCompare(b.claimant));

  const providers = [...new Set(rows.map((r) => clean(r.providerName)).filter(Boolean))];
  const contract = opts.contract || null;

  return {
    institutionName: clean(opts.institutionName || first.institutionName),
    period:
      contract?.beginDate || contract?.endDate ? `${ddmmyyyy(contract.beginDate)} - ${ddmmyyyy(contract.endDate)}` : "",
    providerName: providers.length > 1 ? "Various" : clean(opts.providerName || providers[0] || ""),
    month: monthYear(opts.claimDate || first.claimFromDate || first.providedDate),
    expenseType: opts.expenseType || "Credit",
    branch: "Life & Health",
    policyNo: clean(opts.policyNo || contract?.policyNumber),
    claimNo: clean(opts.claimNo),
    refNo: clean(opts.refNo),
    accepted,
    rejected,
    preparedBy: clean(opts.preparedBy),
    checkedBy: "",
    approvedBy: "LHM",
  };
}

/** Totals and the info block, from the sheet as it is now (after the user's edits). */
export function sheetSummary(sheet) {
  const rejected = (sheet.rejected || []).filter((x) => clean(x.name) || num(x.amount) || clean(x.reason));
  const totals = {
    amount: sheet.accepted.reduce((s, x) => s + num(x.amount), 0),
    net: sheet.accepted.reduce((s, x) => s + num(x.net), 0),
    rejected: rejected.reduce((s, x) => s + num(x.amount), 0),
  };
  // Amount requested = what the provider asked for: accepted bills plus rejected bills
  const requested = totals.amount + totals.rejected;
  return {
    rejected,
    totals,
    info: [
      ["INSURED COMPANY", (sheet.institutionName || "").toUpperCase()],
      ["PERIOD OF INSURANCE", sheet.period],
      ["SERVICE PROVIDER", sheet.providerName],
      ["MONTH", sheet.month],
      ["EXPENSE TYPE", sheet.expenseType],
      ["BRANCH", sheet.branch],
      ["POLICY NO.", sheet.policyNo],
      ["CLAIM NO.", sheet.claimNo],
      ["REF./INV. NO.", clean(sheet.refNo)],
      ["AMOUNT REQUESTED", requested ? `Birr ${money(requested)}` : "Birr"],
    ],
  };
}

/** Runs of consecutive equal values: [{ start, span }] for merging cells. */
function runs(list, key) {
  const out = [];
  list.forEach((x, i) => {
    const prev = out[out.length - 1];
    if (prev && list[prev.start][key] === x[key] && (key !== "claimant" || list[prev.start].employee === x.employee)) {
      prev.span += 1;
    } else {
      out.push({ start: i, span: 1 });
    }
  });
  return out;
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

function signatureLines(sheet) {
  return [
    [`Prepared By : ${clean(sheet.preparedBy)}`, `Checked By : ${clean(sheet.checkedBy)}`, `Approved By : ${clean(sheet.approvedBy)}`],
    [`Signature:${SIGNATURE_LINE}`, `Signature:${SIGNATURE_LINE}`, `Signature:${SIGNATURE_LINE}`],
    [`Date: ${SIGNATURE_LINE}`, `Date: ${SIGNATURE_LINE}`, `Date: ${SIGNATURE_LINE}`],
  ];
}

/* ─────────────────────────────── Excel ─────────────────────────────── */

export async function exportProcessingSheetExcel(sheet, fileName = "Claim_Processing_Sheet", { returnBuffer = false } = {}) {
  const { info, totals, rejected } = sheetSummary(sheet);
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.columns = [{ width: 28.6 }, { width: 23.3 }, { width: 17.7 }, { width: 14 }, { width: 12.3 }, { width: 9.1 }];

  const thin = { style: "thin", color: { argb: "FF000000" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const font = (size, bold = false, extra = {}) => ({ name: FONT, size, bold, ...extra });
  const headFill = { type: "pattern", pattern: "solid", fgColor: { argb: HEAD_FILL } };

  ["NYALA INSURANCE S.CO.", "LIFE AND HEALTH SERVICE CENTER", "MEDICAL CLAIM PROCESSING SHEET"].forEach((t, i) => {
    const row = ws.getRow(3 + i);
    row.height = 16.5;
    const c = row.getCell(1);
    c.value = t;
    c.font = font(11, true, { underline: true });
    c.alignment = { vertical: "middle" };
  });

  info.forEach(([label, value], i) => {
    const row = ws.getRow(6 + i);
    row.height = 15.75;
    const a = row.getCell(1);
    a.value = label;
    a.font = font(11, true);
    a.alignment = { vertical: "middle" };
    const b = row.getCell(2);
    b.value = `: ${value}`;
    b.font = font(11, true);
    b.alignment = { horizontal: "left", vertical: "middle" };
  });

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
    const vals = x ? [x.employee, x.claimant, num(x.amount), num(x.net), x.remark] : ["", "", null, null, ""];
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      c.value = v;
      c.font = font(12);
      c.border = box;
      if (i === 2 || i === 3) c.numFmt = ACCOUNTING;
      if (i < 2) c.alignment = { vertical: "middle" };
      if (i === 4) c.alignment = { horizontal: "center" };
    });
  }
  const lastData = r;
  // Merge each employee's / claimant's run of rows
  if (sheet.accepted.length) {
    for (const [key, col] of [["employee", 1], ["claimant", 2]]) {
      for (const run of runs(sheet.accepted, key)) {
        if (run.span > 1) ws.mergeCells(firstData + run.start, col, firstData + run.start + run.span - 1, col);
      }
    }
  }

  r += 1;
  ws.mergeCells(r, 1, r, 2);
  const tot = ws.getRow(r);
  tot.height = 15.75;
  tot.getCell(1).value = "TOTAL";
  tot.getCell(1).font = font(12, true);
  tot.getCell(1).alignment = { horizontal: "center" };
  tot.getCell(3).value = { formula: `SUM(C${firstData}:C${lastData})`, result: totals.amount };
  tot.getCell(4).value = { formula: `SUM(D${firstData}:D${lastData})`, result: totals.net };
  for (let i = 1; i <= 5; i++) {
    const c = tot.getCell(i);
    c.border = box;
    if (i >= 3 && i <= 4) {
      c.font = font(12, true);
      c.numFmt = ACCOUNTING;
    }
  }

  // Rejected bills appear only when there are some
  if (rejected.length) {
    // Rejected bills: title over the Amount column, as on the signed sheet
    r += 2;
    const rb = ws.getRow(r);
    rb.getCell(2).value = "Rejected bills";
    rb.getCell(2).font = font(12, true);
    rb.getCell(2).alignment = { horizontal: "center" };

    r += 1;
    ws.mergeCells(r, 3, r, 4);
    const rh = ws.getRow(r);
    rh.height = 15.75;
    [["Name of Claimant", 1], ["Amount", 2], ["Reason", 3]].forEach(([t, col]) => {
      const c = rh.getCell(col);
      c.value = t;
      c.font = font(12, true);
      c.fill = headFill;
      c.alignment = { horizontal: col === 1 ? "left" : "center", vertical: "middle" };
    });
    for (let i = 1; i <= 4; i++) rh.getCell(i).border = box;

    const firstRej = r + 1;
    const rejRows = rejected;
    for (const x of rejRows) {
      r += 1;
      ws.mergeCells(r, 3, r, 4);
      const row = ws.getRow(r);
      row.height = 15.75;
      row.getCell(1).value = x ? clean(x.name) : "";
      row.getCell(2).value = x ? num(x.amount) : null;
      row.getCell(2).numFmt = ACCOUNTING;
      row.getCell(3).value = x ? clean(x.reason) : "";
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
    rt.getCell(1).value = "Total";
    rt.getCell(1).font = font(12, true);
    rt.getCell(2).value = { formula: `SUM(B${firstRej}:B${lastRej})`, result: totals.rejected };
    rt.getCell(2).numFmt = ACCOUNTING;
    rt.getCell(2).font = font(12, true);
    for (let i = 1; i <= 4; i++) rt.getCell(i).border = box;
  }

  r += 2;
  signatureLines(sheet).forEach((line, i) => {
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

async function buildPdf(sheet) {
  const { info, totals, rejected } = sheetSummary(sheet);
  const [pdfMod, tableMod] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const jsPDF = pdfMod.jsPDF || pdfMod.default;
  const autoTable = tableMod.autoTable || tableMod.default;
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4", compress: true });
  const pageH = doc.internal.pageSize.getHeight();
  const left = 48;
  const width = doc.internal.pageSize.getWidth() - left * 2;
  const units = [28.6, 23.3, 17.7, 14, 12.3]; // the sample sheet's column widths
  const total = units.reduce((a, b) => a + b, 0);
  const colW = units.map((u) => (u / total) * width);
  const headFill = [221, 217, 196];
  const line = { lineColor: [0, 0, 0], lineWidth: 0.6 };

  let y = 56;
  doc.setFont("times", "bold");
  doc.setFontSize(11.5);
  for (const t of ["NYALA INSURANCE S.CO.", "LIFE AND HEALTH SERVICE CENTER", "MEDICAL CLAIM PROCESSING SHEET"]) {
    doc.text(t, left, y);
    doc.setLineWidth(0.6);
    doc.line(left, y + 1.8, left + doc.getTextWidth(t), y + 1.8);
    y += 14.5;
  }
  doc.setFontSize(11);
  for (const [label, value] of info) {
    doc.text(label, left, y);
    doc.text(`: ${value}`, left + colW[0] + 6, y);
    y += 14;
  }
  y += 8;

  const common = {
    theme: "grid",
    margin: { left, right: left },
    styles: { font: "times", fontSize: 10.5, textColor: [0, 0, 0], cellPadding: { top: 2.5, bottom: 2.5, left: 3, right: 3 }, ...line },
    headStyles: { fillColor: headFill, textColor: [0, 0, 0], fontStyle: "bold", fontSize: 11, ...line },
    footStyles: { fillColor: [255, 255, 255], textColor: [0, 0, 0], fontStyle: "bold", fontSize: 11, ...line },
  };

  // Body with the employee / claimant cells spanning their rows
  const body = [];
  if (sheet.accepted.length) {
    const empStart = new Map(runs(sheet.accepted, "employee").map((x) => [x.start, x.span]));
    const claimStart = new Map(runs(sheet.accepted, "claimant").map((x) => [x.start, x.span]));
    sheet.accepted.forEach((x, i) => {
      const cells = [];
      if (empStart.has(i)) cells.push({ content: x.employee, rowSpan: empStart.get(i), styles: { valign: "middle" } });
      if (claimStart.has(i)) cells.push({ content: x.claimant, rowSpan: claimStart.get(i), styles: { valign: "middle" } });
      cells.push(money(x.amount), money(x.net), x.remark);
      body.push(cells);
    });
  } else {
    body.push(["", "", "", "", ""]);
  }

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
      { content: "TOTAL", styles: { halign: "center" } },
      "",
      { content: money(totals.amount), styles: { halign: "right" } },
      { content: money(totals.net), styles: { halign: "right" } },
      "",
    ]],
    showFoot: "lastPage",
    columnStyles: {
      0: { cellWidth: colW[0] },
      1: { cellWidth: colW[1] },
      2: { cellWidth: colW[2], halign: "right" },
      3: { cellWidth: colW[3], halign: "right" },
      4: { cellWidth: colW[4], halign: "center" },
    },
  });
  y = doc.lastAutoTable.finalY + 18;

  // Rejected bills appear only when there are some
  if (rejected.length) {
    if (y > pageH - 170) {
      doc.addPage();
      y = 56;
    }
    // "Rejected bills" title over the Amount column
    doc.setFont("times", "bold");
    doc.setFontSize(11);
    doc.text("Rejected bills", left + colW[0] + colW[1] / 2, y, { align: "center" });
    y += 4;

    autoTable(doc, {
      ...common,
      startY: y,
      tableWidth: colW[0] + colW[1] + colW[2] + colW[3],
      head: [[
        { content: "Name of Claimant", styles: { halign: "left" } },
        { content: "Amount", styles: { halign: "center" } },
        { content: "Reason", styles: { halign: "center" } },
      ]],
      body: rejected.map((x) => (x ? [clean(x.name), money(x.amount), clean(x.reason)] : ["", "", ""])),
      foot: [["Total", { content: money(totals.rejected), styles: { halign: "right" } }, ""]],
      showFoot: "lastPage",
      columnStyles: {
        0: { cellWidth: colW[0] },
        1: { cellWidth: colW[1], halign: "right" },
        2: { cellWidth: colW[2] + colW[3] },
      },
    });
    y = doc.lastAutoTable.finalY + 26;
  }

  if (!rejected.length) y += 12; // signatures keep their distance from the claims table
  if (y > pageH - 70) {
    doc.addPage();
    y = 60;
  }
  doc.setFont("times", "bold");
  doc.setFontSize(10.5);
  const sigX = [left, left + colW[0] + 6, left + colW[0] + colW[1] + 6];
  signatureLines(sheet).forEach((texts, i) => texts.forEach((t, j) => doc.text(t, sigX[j], y + i * 15)));

  return doc;
}

export async function exportProcessingSheetPdf(sheet, fileName = "Claim_Processing_Sheet", { returnDoc = false } = {}) {
  const doc = await buildPdf(sheet);
  if (returnDoc) return doc;
  doc.save(`${fileName}.pdf`);
}

/** Open the browser's print dialog for the sheet (prints the same PDF). */
export async function printProcessingSheet(sheet) {
  const doc = await buildPdf(sheet);
  const url = URL.createObjectURL(doc.output("blob"));
  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  frame.src = url;
  document.body.appendChild(frame);
  await new Promise((resolve) => {
    frame.onload = () => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } catch {
        window.open(url, "_blank"); // a browser that can't print the frame: open the PDF instead
      }
      resolve();
    };
  });
  // Leave the frame in place while the print dialog is open; clean up later
  setTimeout(() => {
    frame.remove();
    URL.revokeObjectURL(url);
  }, 60000);
}
