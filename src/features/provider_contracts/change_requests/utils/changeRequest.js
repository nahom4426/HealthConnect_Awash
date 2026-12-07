// Pure helpers for reviewing provider change requests.

export const BATCH_STATUS = Object.freeze({ PENDING_REVIEW: "PENDING_REVIEW", FINALIZED: "FINALIZED" });
export const LINE_STATUS = Object.freeze({ PENDING: "PENDING", APPROVED: "APPROVED", REJECTED: "REJECTED" });

const LABELS = Object.freeze({
  PENDING_REVIEW: "Waiting for review",
  FINALIZED: "Finalized",
  PENDING: "Not decided",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  UPDATE: "Change",
  ADD: "New service",
  REMOVE: "Remove",
});

/** Display label for a batch status, line status or change type. Unknown values come back as-is. */
export function statusLabel(value) {
  if (!value) return "";
  return LABELS[value] || String(value);
}

/** Pill classes for a batch or line status. */
export function statusClass(value) {
  switch (value) {
    case "PENDING_REVIEW":
    case "PENDING":
      return "bg-warning-soft text-warning-strong ring-warning/20";
    case "FINALIZED":
    case "APPROVED":
      return "bg-success-soft text-success-strong ring-success/20";
    case "REJECTED":
      return "bg-error-soft text-error-strong ring-error/20";
    default:
      return "bg-surface-muted text-ink-muted ring-line";
  }
}

export const isAdd = (line) => line?.changeType === "ADD";
/** The provider no longer has this code: approving it deactivates the service on this contract. */
export const isRemove = (line) => line?.changeType === "REMOVE";

/**
 * "current -> requested" rows for code, name and price.
 * ADD lines have no current values and every field counts as changed.
 * Returns [{ field, label, isPrice, current, requested, changed }].
 */
export function lineDiffs(line = {}) {
  const add = isAdd(line);
  const rows = [
    ["CODE", "Code", false, line.currentItemCode, line.requestedItemCode],
    ["NAME", "Name", false, line.currentItemName, line.requestedItemName],
    ["PRICE", "Price", true, line.currentPrice, line.requestedPrice],
  ];
  return rows.map(([field, label, isPrice, current, requested]) => {
    const cur = add ? null : current ?? null;
    const req = requested ?? null;
    let changed;
    if (add) changed = true;
    else if (isPrice) changed = Number(cur) !== Number(req);
    else changed = normalize(cur) !== normalize(req);
    return { field, label, isPrice, current: cur, requested: req, changed };
  });
}

function normalize(v) {
  return String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Number of lines still waiting for a decision. */
export function pendingCount(lines = []) {
  return lines.filter((l) => l?.status === LINE_STATUS.PENDING).length;
}

/** { total, approved, rejected, pending } counted from the lines. */
export function lineCounts(lines = []) {
  const approved = lines.filter((l) => l?.status === LINE_STATUS.APPROVED).length;
  const rejected = lines.filter((l) => l?.status === LINE_STATUS.REJECTED).length;
  return { total: lines.length, approved, rejected, pending: lines.length - approved - rejected };
}

/** A batch can be finalized when it isn't finalized yet, has lines, and none is still pending. */
export function canFinalize(batch, lines = []) {
  return batch?.status !== BATCH_STATUS.FINALIZED && lines.length > 0 && pendingCount(lines) === 0;
}

/** "ETB 1,234.50"; empty -> "—". */
export function formatPrice(value) {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `ETB ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** "Dec 1, 2026" (or with time). Empty or invalid -> "". */
export function formatDate(value, withTime = false) {
  if (!value) return "";
  const s = String(value);
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(s);
  const d = dateOnly ? new Date(`${s}T00:00:00`) : new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  const opts = { year: "numeric", month: "short", day: "numeric" };
  if (withTime && !dateOnly) Object.assign(opts, { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleString("en-US", opts);
}

// The backend keeps effective dates as instants at the start of the day in Addis Ababa.
const BUSINESS_OFFSET = "+03:00";

/** "2026-12-01" -> "2026-12-01T00:00:00+03:00" (start of that day in Addis Ababa); empty -> null. */
export function toEffectiveInstant(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  return `${dateStr}T00:00:00${BUSINESS_OFFSET}`;
}

/** The Addis Ababa calendar date ("YYYY-MM-DD") of an instant; empty -> "". */
export function toBusinessDate(instant) {
  if (!instant) return "";
  const d = new Date(instant);
  if (Number.isNaN(d.getTime())) return "";
  const shifted = new Date(d.getTime() + 3 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

/** Today's Addis Ababa date as "YYYY-MM-DD". */
export function todayBusinessDate(now = new Date()) {
  return toBusinessDate(now.toISOString());
}

/**
 * Whether a request line matches a search: code or name (now or requested) or the hub service id, ignoring case.
 * Every typed word must appear ("blood count" finds "Complete blood count"); spaces in a code don't matter
 * ("lab12" finds "LAB 12"). An empty search matches every line.
 */
export function lineMatchesSearch(line = {}, query = "") {
  const q = String(query ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!q) return true;
  const text = [line.requestedItemCode, line.currentItemCode, line.requestedItemName, line.currentItemName, line.generatedServiceId]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .replace(/\s+/g, " ");
  return q.split(" ").every((w) => text.includes(w)) || text.replace(/ /g, "").includes(q.replace(/ /g, ""));
}

/** Unwrap a paged response ({ content } | array) into a list. */
export function pageItems(data) {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.content) ? data.content : [];
}

// ─── Excel (.xlsx) export with dropdown validation ───────────────────────────

const EXPORT_COLUMNS = [
  { key: "service_id",               header: "Service ID",               width: 20 },
  { key: "type",                     header: "Type",                     width: 16 },
  { key: "current_code",             header: "Current Code",             width: 16 },
  { key: "current_name",             header: "Current Name",             width: 30 },
  { key: "current_price",            header: "Current Price",            width: 15 },
  { key: "requested_code",           header: "Requested Code",           width: 16 },
  { key: "requested_name",           header: "Requested Name",           width: 30 },
  { key: "requested_price",          header: "Requested Price",          width: 15 },
  { key: "requested_effective_date", header: "Requested Effective Date", width: 22 },
  { key: "provider_reason",          header: "Provider Reason",          width: 30 },
  { key: "decision",                 header: "Decision",                 width: 16 },
  { key: "rejection_reason",         header: "Rejection Reason",         width: 30 },
  { key: "approved_effective_date",  header: "Approved Effective Date",  width: 22 },
];

const TYPE_LABEL = { ADD: "New service", UPDATE: "Update existing", REMOVE: "Remove" };

/**
 * Build and trigger a download of the change request lines as an Excel file.
 * The decision column has a dropdown (APPROVED / REJECTED).
 * The payer fills it in and imports the file back via ImportCsvDecisions.
 */
export async function exportLinesToXlsx(lines = [], filename = "change-request.xlsx") {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Change Request");

  ws.columns = EXPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));

  // Bold header row
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };

  for (const l of lines) {
    const existing = l.status === LINE_STATUS.APPROVED || l.status === LINE_STATUS.REJECTED ? l.status : "";
    ws.addRow({
      service_id:               l.generatedServiceId ?? "",
      type:                     TYPE_LABEL[l.changeType] ?? (l.changeType ?? ""),
      current_code:             l.currentItemCode ?? "",
      current_name:             l.currentItemName ?? "",
      current_price:            l.currentPrice ?? "",
      requested_code:           l.requestedItemCode ?? "",
      requested_name:           l.requestedItemName ?? "",
      requested_price:          l.requestedPrice ?? "",
      requested_effective_date: toBusinessDate(l.requestedEffectiveDate),
      provider_reason:          l.reason ?? "",
      decision:                 existing,
      rejection_reason:         l.rejectionReason ?? "",
      approved_effective_date:  toBusinessDate(l.approvedEffectiveDate),
    });
  }

  // Dropdown validation on the decision column for all data rows
  const decisionColLetter = String.fromCharCode(64 + EXPORT_COLUMNS.findIndex((c) => c.key === "decision") + 1);
  for (let r = 2; r <= lines.length + 1; r++) {
    ws.getCell(`${decisionColLetter}${r}`).dataValidation = {
      type: "list",
      allowBlank: true,
      formulae: ['"APPROVED,REJECTED"'],
      showDropDown: false, // false = show arrow in Excel
      showErrorMessage: true,
      errorTitle: "Invalid value",
      error: "Please select APPROVED or REJECTED from the dropdown.",
    };
  }

  // Highlight the decision column header
  ws.getCell(`${decisionColLetter}1`).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF9C3" } };

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Import / parse ───────────────────────────────────────────────────────────

/** Split one CSV row respecting double-quoted fields. */
function parseCsvRow(row) {
  const cells = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (inQuote) {
      if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuote = false;
      else cur += ch;
    } else {
      if (ch === '"') inQuote = true;
      else if (ch === ',') { cells.push(cur); cur = ""; }
      else cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

/**
 * Convert an xlsx ArrayBuffer to a 2-D array of strings (rows × cells).
 * Uses the xlsx (SheetJS) library already in the project.
 */
async function xlsxToRows(buffer) {
  const XLSX = await import("xlsx");
  const wb = XLSX.read(buffer, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" }).map((row) =>
    row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))),
  );
}

/**
 * Parse rows (header + data) exported by `exportLinesToXlsx` and cross-check
 * against the loaded lines (matched by `service_id`).
 *
 * Returns `{ decisions, errors }`:
 * - `decisions`: array of `{ itemUuid, status, rejectionReason, approvedEffectiveDate }`
 * - `errors`: array of human-readable per-row error strings
 */
export function parseRowDecisions(rows = [], linesByServiceId = {}) {
  const decisions = [];
  const errors = [];

  if (rows.length < 2) {
    errors.push("The file is empty or has no data rows.");
    return { decisions, errors };
  }

  const headers = rows[0].map((h) => String(h).trim().toLowerCase().replace(/\s+/g, "_"));
  const col = (name) => headers.indexOf(name);

  const idxServiceId = col("service_id");
  const idxDecision  = col("decision");
  const idxReason    = col("rejection_reason");
  const idxDate      = col("approved_effective_date");

  if (idxServiceId < 0 || idxDecision < 0) {
    errors.push("Missing required columns: 'Service ID' and 'Decision'. Make sure to use the exported file.");
    return { decisions, errors };
  }

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    const rowNum = i + 1;

    const serviceId = (cells[idxServiceId] ?? "").trim();
    const decision  = (cells[idxDecision]  ?? "").trim().toUpperCase();
    const reason    = idxReason >= 0 ? (cells[idxReason] ?? "").trim() : "";
    const dateStr   = idxDate   >= 0 ? (cells[idxDate]   ?? "").trim() : "";

    if (!serviceId) { errors.push(`Row ${rowNum}: Service ID is empty — skipped.`); continue; }
    const line = linesByServiceId[serviceId];
    if (!line) { errors.push(`Row ${rowNum}: Service ID "${serviceId}" not found in this request — skipped.`); continue; }
    if (decision !== LINE_STATUS.APPROVED && decision !== LINE_STATUS.REJECTED) {
      if (!decision) continue; // blank decision = intentionally left empty, silently skip
      errors.push(`Row ${rowNum}: decision "${decision}" is not valid; use APPROVED or REJECTED.`);
      continue;
    }
    if (decision === LINE_STATUS.REJECTED && !reason) {
      errors.push(`Row ${rowNum} (${serviceId}): Rejection Reason is required when decision is REJECTED.`);
      continue;
    }

    const approvedEffectiveDate = dateStr ? toEffectiveInstant(dateStr) : null;
    decisions.push({
      itemUuid: line.itemUuid,
      status: decision,
      rejectionReason: reason || undefined,
      approvedEffectiveDate: approvedEffectiveDate || undefined,
    });
  }

  return { decisions, errors };
}

// How long a request has been waiting for review. Amber from WAIT_WARN_DAYS, red from WAIT_LATE_DAYS.
export const WAIT_WARN_DAYS = 2;
export const WAIT_LATE_DAYS = 5;

/** { days, label, tone: "normal" | "warning" | "late" } for a request received at `createdAt`. */
export function waitingAge(createdAt, now = new Date()) {
  const received = createdAt ? new Date(createdAt) : null;
  if (!received || Number.isNaN(received.getTime())) return { days: 0, label: "—", tone: "normal" };
  const hours = Math.max(0, (now.getTime() - received.getTime()) / 36e5);
  const days = Math.floor(hours / 24);
  const label = hours < 1 ? "Just now" : hours < 24 ? `${Math.floor(hours)} h` : `${days} day${days === 1 ? "" : "s"}`;
  const tone = days >= WAIT_LATE_DAYS ? "late" : days >= WAIT_WARN_DAYS ? "warning" : "normal";
  return { days, label, tone };
}

/** Badge classes for waitingAge().tone. */
export function waitingClass(tone) {
  if (tone === "late") return "bg-error-soft text-error-strong ring-error/20";
  if (tone === "warning") return "bg-warning-soft text-warning-strong ring-warning/20";
  return "bg-surface-muted text-ink-muted ring-line";
}
