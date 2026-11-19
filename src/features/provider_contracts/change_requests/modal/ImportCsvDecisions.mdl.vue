<script setup>
/**
 * ImportCsvDecisions — payer uploads a filled-in Excel/CSV file (exported from this request)
 * to bulk-apply APPROVED / REJECTED decisions. Rows are matched by service_id.
 * Invalid rows are shown as warnings; valid rows are posted via the existing bulk-review endpoint.
 * The parent receives the array of updated line objects on close.
 */
import { computed, ref } from "vue";
import { closeModal } from "@customizer/modal-x";
import { toasted } from "@/utils/utils";
import { reviewChangeLines } from "../api/changeRequestApi";
import { LINE_STATUS, parseRowDecisions } from "../utils/changeRequest";

const props = defineProps({
  data: { type: Object, default: () => ({}) },
});

const batchUuid = computed(() => props.data?.batchUuid ?? "");

/** Map generatedServiceId → line, used to match imported rows. */
const linesByServiceId = computed(() => {
  const map = {};
  for (const l of props.data?.lines ?? []) {
    if (l?.generatedServiceId) map[l.generatedServiceId] = l;
  }
  return map;
});

// ─── State ───────────────────────────────────────────────────────────────────
const fileInput = ref(null);
const fileName  = ref("");
const decisions = ref([]);
const parseErrors = ref([]);
const parsed    = ref(false);
const applying  = ref(false);

const approved = computed(() => decisions.value.filter((d) => d.status === LINE_STATUS.APPROVED).length);
const rejected = computed(() => decisions.value.filter((d) => d.status === LINE_STATUS.REJECTED).length);

// ─── File handling ────────────────────────────────────────────────────────────
function reset() {
  fileName.value = "";
  decisions.value = [];
  parseErrors.value = [];
  parsed.value = false;
  applying.value = false;
  if (fileInput.value) fileInput.value.value = "";
}

async function handleFile(e) {
  const file = e.target.files?.[0];  // read before reset() clears the input
  if (!file) return;
  reset();

  const isXlsx = /\.(xlsx|xls)$/i.test(file.name) || file.type.includes("spreadsheet") || file.type.includes("excel");
  const isCsv  = /\.csv$/i.test(file.name) || file.type.includes("csv") || file.type.includes("text");

  if (!isXlsx && !isCsv) {
    parseErrors.value = ["Please upload the Excel file (.xlsx) exported from this request, or a .csv file."];
    parsed.value = true;
    return;
  }

  fileName.value = file.name;

  let rows; // string[][]
  try {
    if (isXlsx) {
      const XLSX = await import("xlsx");
      const buffer = await file.arrayBuffer();
      const wb = XLSX.read(buffer, { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" })
        .map((row) => row.map((cell) => (cell === null || cell === undefined ? "" : String(cell))));
    } else {
      const text = await file.text();
      const rawLines = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
      rows = rawLines.map((line) => {
        const cells = [];
        let cur = "";
        let inQuote = false;
        for (let i = 0; i < line.length; i++) {
          const ch = line[i];
          if (inQuote) {
            if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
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
      }).filter((r) => r.some((c) => c.trim()));
    }
  } catch (err) {
    parseErrors.value = [`Could not read the file: ${err?.message || "unknown error"}`];
    parsed.value = true;
    return;
  }

  const result = parseRowDecisions(rows, linesByServiceId.value);
  decisions.value = result.decisions;
  parseErrors.value = result.errors;
  parsed.value = true;
}

// ─── Apply ───────────────────────────────────────────────────────────────────
function groupDecisions(list) {
  const groups = new Map();
  for (const d of list) {
    const key = `${d.status}|||${d.rejectionReason ?? ""}|||${d.approvedEffectiveDate ?? ""}`;
    if (!groups.has(key)) {
      groups.set(key, { status: d.status, rejectionReason: d.rejectionReason, approvedEffectiveDate: d.approvedEffectiveDate, itemUuids: [] });
    }
    groups.get(key).itemUuids.push(d.itemUuid);
  }
  return [...groups.values()];
}

async function apply() {
  if (!decisions.value.length || applying.value) return;
  applying.value = true;
  try {
    const groups = groupDecisions(decisions.value);
    const results = await Promise.all(
      groups.map((g) =>
        reviewChangeLines(batchUuid.value, {
          itemUuids: g.itemUuids,
          status: g.status,
          ...(g.rejectionReason        ? { rejectionReason: g.rejectionReason }               : {}),
          ...(g.approvedEffectiveDate  ? { approvedEffectiveDate: g.approvedEffectiveDate }    : {}),
        }),
      ),
    );

    const failed = results.filter((r) => !r?.success);
    if (failed.length) {
      toasted(false, failed[0]?.error || "Some decisions could not be applied.");
      return;
    }

    const updatedLines = results.flatMap((r) => {
      const data = r?.data;
      if (Array.isArray(data)) return data;
      if (data && typeof data === "object" && Array.isArray(data.content)) return data.content;
      return [];
    });

    toasted(
      true,
      `Applied ${approved.value} approval${approved.value === 1 ? "" : "s"} and ${rejected.value} rejection${rejected.value === 1 ? "" : "s"}.`,
    );
    closeModal(updatedLines);
  } catch (err) {
    toasted(false, err?.message || "Failed to apply decisions.");
  } finally {
    applying.value = false;
  }
}
</script>

<template>
  <div class="grid place-items-center p-6 min-h-full bg-black/50">
    <div class="w-full max-w-lg bg-white rounded-xl shadow-xl overflow-hidden">
      <!-- Header -->
      <div class="flex justify-between items-center px-6 py-4 border-b border-line">
        <h2 class="text-base font-semibold text-ink">Import decisions from file</h2>
        <button type="button" class="text-ink-muted hover:text-ink" aria-label="Close" @click="closeModal()">✕</button>
      </div>

      <div class="px-6 py-5 space-y-4">
        <!-- Instructions -->
        <p class="text-sm text-ink-muted">
          Upload the Excel file you exported from this request. For each row, select
          <strong class="text-ink">APPROVED</strong> or <strong class="text-ink">REJECTED</strong>
          from the dropdown in the <em>Decision</em> column, and add a rejection reason where needed.
          Rows with no decision are skipped.
        </p>

        <!-- File picker -->
        <div>
          <label class="block mb-1.5 text-sm font-medium text-ink">Excel or CSV file</label>
          <div class="flex gap-2 items-center">
            <label class="flex gap-2 items-center px-4 py-2 text-sm font-medium rounded-xl border cursor-pointer border-line hover:bg-surface-muted text-ink">
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
              </svg>
              Choose file
              <input ref="fileInput" type="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="sr-only" @change="handleFile" />
            </label>
            <span class="text-sm text-ink-muted truncate">{{ fileName || "No file chosen" }}</span>
            <button v-if="fileName" type="button" class="text-xs text-error-strong hover:underline shrink-0" @click="reset">Remove</button>
          </div>
        </div>

        <!-- Parse result -->
        <template v-if="parsed">
          <!-- Summary cards -->
          <div v-if="decisions.length" class="grid grid-cols-2 gap-3">
            <div class="p-3 rounded-xl border bg-success-soft/30 border-success/20">
              <span class="block text-xs text-ink-subtle">Will approve</span>
              <span class="block text-xl font-semibold tabular-nums text-success-strong">{{ approved }}</span>
            </div>
            <div class="p-3 rounded-xl border bg-error-soft/30 border-error/20">
              <span class="block text-xs text-ink-subtle">Will reject</span>
              <span class="block text-xl font-semibold tabular-nums text-error-strong">{{ rejected }}</span>
            </div>
          </div>

          <div v-if="!decisions.length && !parseErrors.length" class="text-sm text-ink-muted">
            No decisions found — make sure the Decision column is filled in.
          </div>

          <!-- Row-level errors / warnings -->
          <div v-if="parseErrors.length" class="rounded-xl border border-warning/30 bg-warning-soft/20 overflow-hidden">
            <div class="px-3 py-2 text-xs font-semibold text-warning-strong border-b border-warning/20">
              {{ parseErrors.length }} row{{ parseErrors.length === 1 ? "" : "s" }} skipped
            </div>
            <ul class="max-h-36 overflow-y-auto divide-y divide-warning/10">
              <li v-for="(err, i) in parseErrors" :key="i" class="px-3 py-1.5 text-xs text-ink">{{ err }}</li>
            </ul>
          </div>
        </template>
      </div>

      <!-- Footer -->
      <div class="flex justify-end gap-3 px-6 py-4 border-t border-line bg-surface-muted/40">
        <button
          type="button"
          class="px-4 py-2 text-sm font-medium rounded-xl border border-line text-ink hover:bg-surface-muted"
          :disabled="applying"
          @click="closeModal()"
        >
          Cancel
        </button>
        <button
          type="button"
          class="px-4 py-2 text-sm font-semibold rounded-xl transition-colors"
          :class="
            decisions.length && !applying
              ? 'bg-primary text-white hover:bg-primary/90'
              : 'bg-surface-muted text-ink-subtle cursor-not-allowed'
          "
          :disabled="!decisions.length || applying"
          @click="apply"
        >
          <template v-if="applying">Applying…</template>
          <template v-else>Apply {{ decisions.length }} decision{{ decisions.length === 1 ? "" : "s" }}</template>
        </button>
      </div>
    </div>
  </div>
</template>
