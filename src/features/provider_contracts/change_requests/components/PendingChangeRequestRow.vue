<script setup>
// Row of the "Waiting for Review" page: one provider change request, with its contract and how long it has waited.
import { formatDate, waitingAge, waitingClass } from "../utils/changeRequest";

const props = defineProps({
  rowData: { type: Array, required: true },
  rowKeys: { type: Array, required: true },
  headKeys: { type: Array, required: true },
  currentPage: { type: Number, default: 1 },
  perPage: { type: Number, default: 25 },
  openRequest: { type: Function, required: true },
});

const toDecide = (b) => Math.max(0, (b?.totalItems || 0) - (b?.approvedCount || 0) - (b?.rejectedCount || 0));
const contractStatusLabel = (s) => (s ? s.charAt(0) + s.slice(1).toLowerCase() : "");
</script>

<template>
  <tr
    v-for="(batch, idx) in rowData"
    :key="batch?.priceNegotiationUuid || idx"
    class="bg-white border-b transition-colors duration-150 ease-in-out cursor-pointer hover:bg-surface-muted"
    @click="openRequest(batch)"
  >
    <td class="px-4 py-3 text-sm font-medium text-ink-subtle">{{ (props.currentPage - 1) * props.perPage + idx + 1 }}</td>

    <td class="p-3 py-4 whitespace-nowrap">
      <div class="text-sm font-medium text-ink">{{ formatDate(batch.createdAt, true) || "—" }}</div>
      <div v-if="batch.submittedBy" class="text-xs text-ink-subtle">by {{ batch.submittedBy }}</div>
    </td>

    <td class="p-3 py-4">
      <div class="text-sm font-medium text-ink">{{ batch.providerName || "—" }}</div>
      <div class="flex flex-wrap gap-1.5 items-center text-xs text-ink-subtle">
        <span class="truncate max-w-[260px]" :title="batch.contractName">{{ batch.contractName || "—" }}</span>
        <span
          v-if="batch.contractStatus && batch.contractStatus !== 'ACTIVE'"
          class="px-1.5 py-0.5 rounded-md ring-1 bg-surface-muted text-ink-muted ring-line"
        >{{ contractStatusLabel(batch.contractStatus) }}</span>
      </div>
    </td>

    <td class="p-3 py-4">
      <div class="max-w-[280px] text-sm text-ink break-words">{{ batch.description || "—" }}</div>
    </td>

    <td class="p-3 py-4 text-xs whitespace-nowrap tabular-nums text-ink-muted">
      <div class="font-medium text-ink">{{ batch.totalItems || 0 }} line{{ batch.totalItems === 1 ? "" : "s" }}</div>
      <span v-if="toDecide(batch)" class="text-warning-strong">{{ toDecide(batch) }} to decide</span>
      <span v-else class="text-success-strong">all decided, ready to finalize</span>
    </td>

    <td class="p-3 py-4 whitespace-nowrap">
      <span
        class="px-2.5 py-1 text-xs font-medium rounded-full ring-1"
        :class="waitingClass(waitingAge(batch.createdAt).tone)"
        :title="`Received ${formatDate(batch.createdAt, true)}`"
      >{{ waitingAge(batch.createdAt).label }}</span>
    </td>

    <td v-if="headKeys.find((h) => h.toLowerCase() === 'actions')" class="p-3">
      <button
        type="button"
        class="flex gap-2 items-center px-3 py-1.5 text-sm font-semibold rounded-xl border transition-all duration-200 hover:shadow-sm text-primary bg-primary/5 border-primary/20 hover:bg-primary/10"
        @click.stop="openRequest(batch)"
      >
        Review
      </button>
    </td>
  </tr>
</template>
