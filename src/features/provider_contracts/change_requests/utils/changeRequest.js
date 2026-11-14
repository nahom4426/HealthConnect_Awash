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

/** Unwrap a paged response ({ content } | array) into a list. */
export function pageItems(data) {
  if (Array.isArray(data)) return data;
  return Array.isArray(data?.content) ? data.content : [];
}

// ─── CSV export ─────────────────────────────────────────────────────────────

const CSV_HEADERS = [
  "item_uuid",
  "service_id",
  "change_type",
  "current_code",
  "current_name",
  "current_price",
  "requested_code",
  "requested_name",
  "requested_price",
  "requested_effective_date",
  "provider_reason",
  "decision",
  "rejection_reason",
  "approved_effective_date",
];

function csvCell(v) {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote if it contains comma, quote or newline
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Build and trigger a download of the change request lines as a CSV.
 * The payer fills `decision` (APPROVED / REJECTED), `rejection_reason` and
 * optionally `approved_effective_date`, then imports it back via ImportCsvDecisions.
 */
export function exportLinesToCsv(lines = [], filename = "change-request.csv") {
  const rows = [CSV_HEADERS];
  for (const l of lines) {
    rows.push([
      l.itemUuid ?? "",
      l.generatedServiceId ?? "",
      l.changeType ?? "",
      l.currentItemCode ?? "",
      l.currentItemName ?? "",
      l.currentPrice ?? "",
      l.requestedItemCode ?? "",
      l.requestedItemName ?? "",
      l.requestedPrice ?? "",
      toBusinessDate(l.requestedEffectiveDate),
      l.reason ?? "",
      l.status === LINE_STATUS.APPROVED || l.status === LINE_STATUS.REJECTED ? l.status : "",
      l.rejectionReason ?? "",
      toBusinessDate(l.approvedEffectiveDate),
    ]);
  }
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── CSV import / parse ──────────────────────────────────────────────────────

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
 * Parse a CSV text exported by `exportLinesToCsv` and cross-check it against
 * the loaded lines (matched by `item_uuid`).
 *
 * Returns `{ decisions, errors }`:
 * - `decisions`: array of `{ itemUuid, status, rejectionReason, approvedEffectiveDate }` (only valid rows)
 * - `errors`: array of human-readable error strings (row-level problems)
 */
export function parseCsvDecisions(csvText, linesByUuid = {}) {
  const rawRows = csvText.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const decisions = [];
  const errors = [];

  if (!rawRows.length) {
    errors.push("The file is empty.");
    return { decisions, errors };
  }

  const headers = parseCsvRow(rawRows[0]).map((h) => h.trim().toLowerCase());
  const col = (name) => headers.indexOf(name);

  const idxUuid = col("item_uuid");
  const idxDecision = col("decision");
  const idxReason = col("rejection_reason");
  const idxDate = col("approved_effective_date");

  if (idxUuid < 0 || idxDecision < 0) {
    errors.push("Missing required columns: item_uuid and decision. Make sure to use the exported CSV.");
    return { decisions, errors };
  }

  for (let i = 1; i < rawRows.length; i++) {
    const raw = rawRows[i].trim();
    if (!raw) continue;
    const cells = parseCsvRow(raw);
    const rowNum = i + 1;

    const uuid = (cells[idxUuid] ?? "").trim();
    const decision = (cells[idxDecision] ?? "").trim().toUpperCase();
    const reason = idxReason >= 0 ? (cells[idxReason] ?? "").trim() : "";
    const dateStr = idxDate >= 0 ? (cells[idxDate] ?? "").trim() : "";

    if (!uuid) { errors.push(`Row ${rowNum}: item_uuid is empty — skipped.`); continue; }
    if (!linesByUuid[uuid]) { errors.push(`Row ${rowNum}: item_uuid "${uuid}" not found in this request — skipped.`); continue; }
    if (decision !== LINE_STATUS.APPROVED && decision !== LINE_STATUS.REJECTED) {
      if (!decision) { errors.push(`Row ${rowNum}: decision is empty — skipped.`); }
      else { errors.push(`Row ${rowNum}: decision "${decision}" is invalid; use APPROVED or REJECTED.`); }
      continue;
    }
    if (decision === LINE_STATUS.REJECTED && !reason) {
      errors.push(`Row ${rowNum}: rejection_reason is required when decision is REJECTED.`);
      continue;
    }

    const approvedEffectiveDate = dateStr ? toEffectiveInstant(dateStr) : null;
    decisions.push({ itemUuid: uuid, status: decision, rejectionReason: reason || undefined, approvedEffectiveDate: approvedEffectiveDate || undefined });
  }

  return { decisions, errors };
}
