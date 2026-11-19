<script setup>
// Row component for the change request list (ChangeRequestList.vue). Renders every <tr> itself.
import { formatDate, statusClass, statusLabel, waitingAge, waitingClass } from "../utils/changeRequest";

const props = defineProps({
  rowData: { type: Array, required: true },
  rowKeys: { type: Array, required: true },
  headKeys: { type: Array, required: true },
  currentPage: { type: Number, default: 1 },
  perPage: { type: Number, default: 25 },
  openRequest: { type: Function, required: true },
});

const waiting = (b) => Math.max(0, (b?.totalItems || 0) - (b?.approvedCount || 0) - (b?.rejectedCount || 0));
</script>

<template>
  <tr
    v-for="(batch, idx) in rowData"
    :key="batch?.priceNegotiationUuid || idx"
    class="bg-white border-b transition-colors duration-150 ease-in-out hover:bg-surface-muted"
  >
    <td class="px-4 py-3 text-sm font-medium text-ink-subtle">{{ (props.currentPage - 1) * props.perPage + idx + 1 }}</td>

    <td class="p-3 py-4 whitespace-nowrap">
      <div class="text-sm font-medium text-ink">{{ formatDate(batch.createdAt, true) || "—" }}</div>
      <div v-if="batch.submittedBy" class="text-xs text-ink-subtle">by {{ batch.submittedBy }}</div>
    </td>

    <td class="p-3 py-4">
      <div class="max-w-[320px] text-sm text-ink break-words">{{ batch.description || "—" }}</div>
    </td>

    <td class="p-3 py-4 whitespace-nowrap">
      <span class="px-2.5 py-1 text-xs font-medium rounded-full ring-1" :class="statusClass(batch.status)">
        {{ statusLabel(batch.status) }}
      </span>
      <div v-if="batch.status === 'PENDING_REVIEW'" class="mt-1.5">
        <span
          class="px-2 py-0.5 text-[11px] font-medium rounded-full ring-1"
          :class="waitingClass(waitingAge(batch.createdAt).tone)"
        >waiting {{ waitingAge(batch.createdAt).label }}</span>
      </div>
      <div v-if="batch.status === 'FINALIZED' && (batch.finalizedBy || batch.finalizedAt)" class="mt-1 text-xs text-ink-subtle">
        {{ batch.finalizedBy ? `by ${batch.finalizedBy}` : "" }}
        {{ batch.finalizedAt ? `· ${formatDate(batch.finalizedAt)}` : "" }}
      </div>
    </td>

    <td class="p-3 py-4 text-xs whitespace-nowrap tabular-nums text-ink-muted">
      <div class="font-medium text-ink">{{ batch.totalItems || 0 }} line{{ batch.totalItems === 1 ? "" : "s" }}</div>
      <span class="text-success-strong">{{ batch.approvedCount || 0 }} approved</span> ·
      <span class="text-error-strong">{{ batch.rejectedCount || 0 }} rejected</span>
      <template v-if="waiting(batch)"> · <span class="text-warning-strong">{{ waiting(batch) }} to decide</span></template>
    </td>

    <td v-if="headKeys.find((h) => h.toLowerCase() === 'actions')" class="p-3">
      <button
        type="button"
        class="flex gap-2 items-center px-3 py-1.5 text-sm font-semibold rounded-xl border transition-all duration-200 hover:shadow-sm"
        :class="
          batch.status === 'FINALIZED'
            ? 'text-ink-muted bg-surface-muted border-line hover:bg-surface'
            : 'text-primary bg-primary/5 border-primary/20 hover:bg-primary/10'
        "
        @click="openRequest(batch)"
      >
        {{ batch.status === "FINALIZED" ? "View" : "Review" }}
      </button>
    </td>
  </tr>
</template>
