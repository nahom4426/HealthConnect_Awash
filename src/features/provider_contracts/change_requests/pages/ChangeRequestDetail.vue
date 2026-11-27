<script setup>
// One provider change request: its lines with "now -> requested" values, per-line approve / reject,
// and finalize. Route: /active_contract/services/:id/:providerUuid/change-requests/:batchUuid
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { openModal } from "@customizer/modal-x";
import Button from "@/components/Button.vue";
import { useApiRequest } from "@/composables/useApiRequest";
import { hasPrivilege } from "@/scripts/privilegeRefresh";
import { toasted } from "@/utils/utils";
import { finalizeChangeRequest, getChangeRequestLines, getChangeRequests } from "../api/changeRequestApi";
import {
  canFinalize,
  exportLinesToXlsx,
  formatDate,
  formatPrice,
  isAdd,
  isRemove,
  lineCounts,
  lineDiffs,
  pageItems,
  lineMatchesSearch,
  statusClass,
  statusLabel,
} from "../utils/changeRequest";
import { useChangeRequestAlerts } from "@/stores/changeRequestAlerts";

const changeRequestAlerts = useChangeRequestAlerts();
const route = useRoute();
const router = useRouter();
const contractUuid = computed(() => String(route.params.id || ""));
const batchUuid = computed(() => String(route.params.batchUuid || ""));
const providerName = computed(() => (route.query.providerName ? String(route.query.providerName) : ""));

// Header: shown at once from the list (history state), then refreshed from the contract's request list
// (there's no endpoint for a single request).
const batch = ref(window.history.state?.changeRequestBatch || null);
const lines = ref([]);
const loading = ref(false);
const loadError = ref("");

// A request can have up to 2000 lines: fetch every page so counts and Finalize see all of them.
const LINES_PAGE_SIZE = 500;
async function loadAllLines() {
  const first = await getChangeRequestLines(batchUuid.value, { page: 1, limit: LINES_PAGE_SIZE });
  if (!first?.success) return first;
  const all = [...pageItems(first.data)];
  const totalPages = Number(first.data?.totalPages) || 1;
  for (let page = 2; page <= totalPages; page++) {
    const res = await getChangeRequestLines(batchUuid.value, { page, limit: LINES_PAGE_SIZE });
    if (!res?.success) return res;
    all.push(...pageItems(res.data));
  }
  return { success: true, data: all };
}

async function load() {
  loading.value = true;
  loadError.value = "";
  try {
    const [batchesRes, linesRes] = await Promise.all([
      getChangeRequests(contractUuid.value, { page: 1, limit: 200 }),
      loadAllLines(),
    ]);
    if (batchesRes?.success) {
      const found = pageItems(batchesRes.data).find((b) => b.priceNegotiationUuid === batchUuid.value);
      if (found) batch.value = found;
    }
    if (!linesRes?.success) {
      loadError.value = linesRes?.error || "Couldn't load the request lines.";
      return;
    }
    lines.value = pageItems(linesRes.data);
    if (!batch.value && !batchesRes?.success) loadError.value = batchesRes?.error || "Couldn't load the request.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const finalized = computed(() => batch.value?.status === "FINALIZED");
const canReview = computed(() => hasPrivilege("Update_eligible_service") && !finalized.value);
const counts = computed(() => lineCounts(lines.value));

// Status filter for the lines; the count cards double as the filter buttons.
const filter = ref("ALL");
// Search by code or name; works together with the status filter
const search = ref("");
const narrowed = computed(() => filter.value !== "ALL" || search.value.trim() !== "");
function showAll() {
  filter.value = "ALL";
  search.value = "";
}
const FILTERS = [
  { value: "ALL", label: "Lines", countKey: "total", tone: "text-ink" },
  { value: "APPROVED", label: "Approved", countKey: "approved", tone: "text-success-strong" },
  { value: "REJECTED", label: "Rejected", countKey: "rejected", tone: "text-error-strong" },
  { value: "PENDING", label: "To decide", countKey: "pending", tone: "text-warning-strong" },
];
// Keep each line's position in the request so numbering doesn't change when filtering.
const visibleLines = computed(() =>
  lines.value
    .map((line, index) => ({ line, number: index + 1 }))
    .filter(({ line }) => filter.value === "ALL" || line.status === filter.value)
    .filter(({ line }) => lineMatchesSearch(line, search.value)),
);
const finalizeReady = computed(() => canReview.value && canFinalize(batch.value, lines.value));

function decide(line, decision) {
  openModal("ReviewChangeLine", { line, decision }, (updated) => {
    if (!updated || typeof updated !== "object") return;
    lines.value = lines.value.map((l) => (l.itemUuid === line.itemUuid ? { ...l, ...updated } : l));
  });
}

// Selection for bulk decisions. Kept across filters, so "To decide → select all → approve" and then
// "Approved → pick a few → reject" both work. Replaced (not mutated) so computeds see each change.
const selectedIds = ref(new Set());
const selectedLines = computed(() => lines.value.filter((l) => selectedIds.value.has(l.itemUuid)));
const visibleIds = computed(() => visibleLines.value.map(({ line }) => line.itemUuid).filter(Boolean));
const allVisibleSelected = computed(
  () => visibleIds.value.length > 0 && visibleIds.value.every((id) => selectedIds.value.has(id)),
);

function toggleLine(id) {
  const next = new Set(selectedIds.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  selectedIds.value = next;
}
function toggleAllVisible() {
  const next = new Set(selectedIds.value);
  const select = !allVisibleSelected.value;
  for (const id of visibleIds.value) {
    if (select) next.add(id);
    else next.delete(id);
  }
  selectedIds.value = next;
}
function clearSelection() {
  selectedIds.value = new Set();
}

function bulkDecide(decision) {
  if (!selectedLines.value.length) return;
  openModal(
    "BulkReviewChangeLines",
    { batchUuid: batchUuid.value, lines: selectedLines.value, decision },
    (updated) => {
      if (!Array.isArray(updated) || !updated.length) return;
      const byId = new Map(updated.map((u) => [u.itemUuid, u]));
      lines.value = lines.value.map((l) => (byId.has(l.itemUuid) ? { ...l, ...byId.get(l.itemUuid) } : l));
      clearSelection();
    },
  );
}

function doExport() {
  const name = `change-request-${batchUuid.value.slice(0, 8)}.xlsx`;
  exportLinesToXlsx(lines.value, name);
}

function importCsv() {
  openModal(
    "ImportCsvDecisions",
    { batchUuid: batchUuid.value, lines: lines.value },
    (updatedLines) => {
      if (!Array.isArray(updatedLines) || !updatedLines.length) return;
      const byId = new Map(updatedLines.map((u) => [u.itemUuid, u]));
      lines.value = lines.value.map((l) => (byId.has(l.itemUuid) ? { ...l, ...byId.get(l.itemUuid) } : l));
    },
  );
}

const finalizeReq = useApiRequest();
function finalize() {
  const { approved, rejected } = counts.value;
  openModal(
    "Confirmation",
    {
      title: "Finalize this request?",
      message:
        `${approved} approved and ${rejected} rejected line${approved + rejected === 1 ? "" : "s"}. ` +
        "Approved lines update or add the eligible services on this contract. " +
        "The provider is notified automatically. Decisions can't be changed afterwards.",
      confirmText: "Finalize",
      cancelText: "Cancel",
      tone: "primary",
    },
    (yes) => {
      if (!yes) return;
      finalizeReq.send(
        () => finalizeChangeRequest(batchUuid.value),
        (res) => {
          if (!res.success) return; // the error is already shown as a toast
          toasted(true, typeof res.data === "string" && res.data ? res.data : "Request finalized");
          load();
          changeRequestAlerts.refresh(); // the menu and contract-list badges drop this request at once
        },
      );
    },
  );
}

function back() {
  const { id, providerUuid } = route.params;
  const name = providerName.value ? `/${encodeURIComponent(providerName.value)}` : "";
  router.push({ path: `/active_contract/services/${id}/${providerUuid}${name}`, query: { tab: "change-requests" } });
}

const show = (v, isPrice) => (isPrice ? formatPrice(v) : v === null || v === undefined || v === "" ? "—" : v);
</script>

<template>
  <div class="flex flex-col gap-5 p-6 bg-white rounded-lg">
    <!-- Header -->
    <div class="flex flex-wrap gap-4 justify-between items-start">
      <div class="min-w-0">
        <button type="button" class="mb-2 text-sm font-medium text-primary hover:underline" @click="back">
          ← Back to {{ providerName || "contract services" }}
        </button>
        <h1 class="text-xl font-semibold text-ink">Provider change request</h1>
        <p class="mt-1 text-sm text-ink-muted">
          <template v-if="batch?.providerName">{{ batch.providerName }} · </template>
          <template v-if="batch?.submittedBy">sent by {{ batch.submittedBy }} · </template>
          received {{ formatDate(batch?.createdAt, true) || "—" }}
        </p>
        <p v-if="batch?.description" class="mt-2 max-w-3xl text-sm text-ink break-words">
          <span class="font-medium text-ink-muted">Reason:</span> {{ batch.description }}
        </p>
      </div>
      <div class="flex flex-wrap gap-2 items-center">
        <span v-if="batch?.status" class="px-2.5 py-1 text-xs font-medium rounded-full ring-1" :class="statusClass(batch.status)">
          {{ statusLabel(batch.status) }}
        </span>
        <Button type="secondary" size="sm" :pending="loading" @click="load">Refresh</Button>
        <Button
          v-if="canReview && lines.length"
          type="secondary"
          size="sm"
          title="Download all lines as CSV to review offline"
          @click="doExport"
        >
          ↓ Export CSV
        </Button>
        <Button
          v-if="canReview"
          type="secondary"
          size="sm"
          title="Upload a filled-in CSV to apply decisions in bulk"
          @click="importCsv"
        >
          ↑ Import decisions
        </Button>
        <Button
          v-if="canReview"
          size="sm"
          :pending="finalizeReq.pending.value"
          :disabled="!finalizeReady"
          :title="finalizeReady ? '' : 'Approve or reject every line first'"
          @click="finalize"
        >
          Finalize
        </Button>
      </div>
    </div>

    <!-- Counts, also the status filter -->
    <div class="grid grid-cols-2 gap-3 sm:grid-cols-4" role="group" aria-label="Filter lines by status">
      <button
        v-for="f in FILTERS"
        :key="f.value"
        type="button"
        class="p-3 text-left rounded-xl border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        :class="filter === f.value ? 'border-primary bg-primary/5 ring-1 ring-primary/30' : 'border-line hover:bg-surface-muted'"
        :aria-pressed="filter === f.value"
        @click="filter = f.value"
      >
        <span class="block text-xs text-ink-subtle">{{ f.label }}</span>
        <span class="block text-lg font-semibold tabular-nums" :class="f.tone">{{ counts[f.countKey] }}</span>
      </button>
    </div>
    <div class="flex overflow-hidden items-center -mt-1 w-full max-w-md rounded-lg border bg-surface-muted border-line focus-within:border-primary">
      <span class="grid place-items-center w-10 h-10 text-ink-subtle" aria-hidden="true">
        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
        </svg>
      </span>
      <input
        v-model="search"
        type="search"
        placeholder="Search code or name, e.g. LAB 12"
        aria-label="Search request lines by code or name"
        class="flex-1 pr-3 h-10 text-sm bg-transparent outline-none"
      />
    </div>
    <div class="flex flex-wrap gap-x-4 gap-y-2 items-center -mt-2 text-xs text-ink-subtle">
      <label v-if="canReview && visibleIds.length" class="inline-flex gap-2 items-center font-medium cursor-pointer text-ink">
        <input
          type="checkbox"
          class="w-4 h-4 rounded cursor-pointer accent-primary"
          :checked="allVisibleSelected"
          @change="toggleAllVisible"
        />
        Select all {{ visibleIds.length }} shown
      </label>
      <span v-if="narrowed">
        Showing {{ visibleLines.length }} of {{ counts.total }} lines.
        <button type="button" class="font-medium text-primary hover:underline" @click="showAll">Show all</button>
      </span>
    </div>

    <div
      v-if="finalized"
      class="px-4 py-3 text-sm rounded-xl border bg-success-soft/40 border-success/20 text-ink"
    >
      Finalized<template v-if="batch?.finalizedBy"> by {{ batch.finalizedBy }}</template>
      <template v-if="batch?.finalizedAt"> on {{ formatDate(batch.finalizedAt, true) }}</template>. Approved lines were
      applied and the provider was notified.
    </div>
    <div
      v-else-if="canReview && counts.pending"
      class="px-4 py-3 text-sm rounded-xl border bg-warning-soft/40 border-warning/20 text-ink"
    >
      Approve or reject each line as a whole, then finalize. You can change a decision until you finalize.
    </div>

    <div v-if="loadError" class="px-4 py-3 text-sm rounded-xl border bg-error-soft border-error/20 text-error-strong">
      {{ loadError }}
    </div>

    <div v-if="loading && !lines.length" class="py-10 text-sm text-center text-ink-subtle">Loading the request…</div>

    <!-- Lines -->
    <ol v-else class="flex flex-col gap-3" aria-label="Request lines">
      <li
        v-for="{ line, number } in visibleLines"
        :key="line.itemUuid || number"
        class="p-4 rounded-xl border shadow-sm"
        :class="[
          selectedIds.has(line.itemUuid) ? 'border-primary ring-1 ring-primary/30' : 'border-line',
          line.status === 'PENDING' && !finalized ? 'bg-warning-soft/10' : 'bg-white',
        ]"
      >
        <div class="flex flex-wrap gap-3 justify-between items-start mb-3">
          <div class="flex gap-3 items-start min-w-0">
            <input
              v-if="canReview"
              type="checkbox"
              class="mt-0.5 w-4 h-4 rounded cursor-pointer shrink-0 accent-primary"
              :checked="selectedIds.has(line.itemUuid)"
              :aria-label="`Select line ${number}`"
              @change="toggleLine(line.itemUuid)"
            />
            <div class="min-w-0">
            <p class="text-sm font-semibold text-ink break-words">
              {{ number }}. {{ line.requestedItemName || line.currentItemName || "Service" }}
            </p>
            <p class="mt-0.5 text-xs text-ink-subtle">
              <template v-if="line.generatedServiceId">{{ line.generatedServiceId }}</template>
              <template v-if="line.requestedEffectiveDate"> · requested from {{ formatDate(line.requestedEffectiveDate) }}</template>
              <template v-if="line.approvedEffectiveDate && line.status === 'APPROVED'">
                · price starts {{ formatDate(line.approvedEffectiveDate) }}</template
              >
            </p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2 items-center">
            <span
              class="px-2 py-0.5 text-xs font-semibold rounded-md border"
              :class="isAdd(line) ? 'bg-primary/10 text-primary border-primary/20' : isRemove(line) ? 'bg-error-soft text-error-strong border-error/20' : 'bg-surface-muted text-ink-muted border-line'"
            >
              {{ statusLabel(line.changeType || "UPDATE") }}
            </span>
            <span class="px-2.5 py-1 text-xs font-medium rounded-full ring-1" :class="statusClass(line.status)">
              {{ statusLabel(line.status) }}
            </span>
          </div>
        </div>

        <div class="grid gap-4 lg:grid-cols-3">
          <!-- now -> requested -->
          <div class="overflow-x-auto lg:col-span-2">
            <table class="w-full text-sm">
              <caption class="sr-only">Values for line {{ number }}</caption>
              <thead>
                <tr class="text-xs text-left border-b text-ink-subtle border-line">
                  <th scope="col" class="py-1.5 pr-4 font-medium">Field</th>
                  <th scope="col" class="py-1.5 pr-4 font-medium">{{ isAdd(line) ? "New service" : isRemove(line) ? "To be removed" : "Now → requested" }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in lineDiffs(line)" :key="d.field" class="border-b last:border-0 border-line">
                  <th scope="row" class="py-1.5 pr-4 font-medium text-left text-ink-muted">{{ d.label }}</th>
                  <td class="py-1.5 pr-4" :class="d.isPrice ? 'tabular-nums' : ''">
                    <template v-if="isAdd(line)">
                      <span class="font-semibold text-ink">{{ show(d.requested, d.isPrice) }}</span>
                    </template>
                    <template v-else-if="isRemove(line)">
                      <span class="line-through text-ink-subtle">{{ show(d.current, d.isPrice) }}</span>
                    </template>
                    <template v-else-if="d.changed">
                      <span class="line-through text-ink-subtle">{{ show(d.current, d.isPrice) }}</span>
                      <span class="mx-1.5 text-ink-subtle" aria-hidden="true">→</span>
                      <span class="sr-only">requested</span>
                      <span class="px-1 font-semibold rounded text-ink bg-warning-soft">{{ show(d.requested, d.isPrice) }}</span>
                    </template>
                    <template v-else>
                      <span class="text-ink">{{ show(d.current, d.isPrice) }}</span>
                      <span class="ml-1.5 text-xs text-ink-subtle">(no change)</span>
                    </template>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- other values and the decision -->
          <div class="flex flex-col gap-2 text-sm">
            <p v-if="isRemove(line)" class="px-3 py-2 text-xs rounded-lg bg-error-soft text-error-strong">
              The provider no longer has this code. Approving removes the service from this contract; its past visits
              stay as they are. If you reject, the service stays, but visits with it are refused by the provider's system.
            </p>
            <div>
              <span class="text-xs text-ink-subtle">Category</span>
              <p class="text-ink">
                {{ line.requestedCategory || "—" }}<template v-if="line.requestedSubCategory"> / {{ line.requestedSubCategory }}</template>
              </p>
            </div>
            <div v-if="line.requestedDescription">
              <span class="text-xs text-ink-subtle">Description</span>
              <p class="text-ink break-words">{{ line.requestedDescription }}</p>
            </div>
            <div v-if="line.reason">
              <span class="text-xs text-ink-subtle">Provider's note</span>
              <p class="text-ink break-words">{{ line.reason }}</p>
            </div>
            <div v-if="line.status === 'REJECTED' && line.rejectionReason" class="px-3 py-2 rounded-lg bg-error-soft">
              <span class="text-xs text-error-strong">Rejection reason</span>
              <p class="text-ink break-words">{{ line.rejectionReason }}</p>
            </div>
            <p v-if="line.reviewedBy || line.reviewedAt" class="text-xs text-ink-subtle">
              Decided<template v-if="line.reviewedBy"> by {{ line.reviewedBy }}</template>
              <template v-if="line.reviewedAt"> on {{ formatDate(line.reviewedAt, true) }}</template>
            </p>
          </div>
        </div>

        <div v-if="canReview" class="flex flex-wrap gap-2 justify-end pt-3 mt-3 border-t border-line">
          <button
            type="button"
            class="px-3 py-1.5 text-sm font-semibold rounded-xl border transition-all duration-200 text-error-strong bg-error-soft border-error/20 hover:shadow-sm"
            @click="decide(line, 'REJECTED')"
          >
            {{ line.status === "REJECTED" ? "Edit rejection" : "Reject" }}
          </button>
          <button
            v-if="line.status !== 'APPROVED'"
            type="button"
            class="px-3 py-1.5 text-sm font-semibold rounded-xl border transition-all duration-200 text-success-strong bg-success-soft border-success/20 hover:shadow-sm"
            @click="decide(line, 'APPROVED')"
          >
            Approve
          </button>
        </div>
      </li>
      <li v-if="!loading && !lines.length && !loadError" class="py-8 text-sm text-center text-ink-subtle">
        This request has no lines.
      </li>
      <li v-else-if="!loading && lines.length && !visibleLines.length" class="py-8 text-sm text-center text-ink-subtle">
        {{ search.trim() ? `No lines match “${search.trim()}”${filter !== "ALL" ? " with this status" : ""}.` : "No lines with this status." }}
      </li>
    </ol>

    <!-- Bulk actions: stay on screen while scrolling through long requests -->
    <div
      v-if="canReview && selectedIds.size"
      class="flex sticky bottom-0 z-10 flex-wrap gap-3 justify-between items-center px-6 py-3 -mx-6 -mb-6 border-t shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.15)] backdrop-blur bg-white/95 border-line"
      role="region"
      aria-label="Bulk decision"
    >
      <p class="text-sm text-ink">
        <span class="font-semibold tabular-nums">{{ selectedIds.size }}</span>
        line{{ selectedIds.size === 1 ? "" : "s" }} selected
        <button type="button" class="ml-2 font-medium text-primary hover:underline" @click="clearSelection">Clear</button>
      </p>
      <div class="flex gap-2">
        <button
          type="button"
          class="px-4 h-10 text-sm font-semibold rounded-xl border transition-all duration-200 text-error-strong bg-error-soft border-error/20 hover:shadow-sm"
          @click="bulkDecide('REJECTED')"
        >
          Reject selected
        </button>
        <button
          type="button"
          class="px-4 h-10 text-sm font-semibold rounded-xl border transition-all duration-200 text-success-strong bg-success-soft border-success/20 hover:shadow-sm"
          @click="bulkDecide('APPROVED')"
        >
          Approve selected
        </button>
      </div>
    </div>
  </div>
</template>
