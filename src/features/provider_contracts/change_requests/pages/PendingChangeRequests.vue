<script setup>
// "Waiting for Review": every provider change request that is not finalized yet, across all contracts,
// oldest first, so reviewers can work through them without opening each contract.
import { onMounted } from "vue";
import { useRouter } from "vue-router";
import Table from "@/components/Table.vue";
import { usePagination } from "@/composables/usePagination";
import { useChangeRequestAlerts } from "@/stores/changeRequestAlerts";
import { getPendingChangeRequests } from "../api/changeRequestApi";
import { WAIT_LATE_DAYS, WAIT_WARN_DAYS } from "../utils/changeRequest";
import PendingChangeRequestRow from "../components/PendingChangeRequestRow.vue";

const router = useRouter();
const alerts = useChangeRequestAlerts();

const pagination = usePagination({
  perPage: 25,
  cb: ({ page, limit }) => getPendingChangeRequests({ page, limit }),
});

// The menu count should match what this page shows.
onMounted(() => alerts.refresh());

function open(batch) {
  router.push({
    path: `/active_contract/services/${batch.contractUuid}/${batch.providerUuid}/change-requests/${batch.priceNegotiationUuid}`,
    query: batch.providerName ? { providerName: batch.providerName } : {},
    state: { changeRequestBatch: JSON.parse(JSON.stringify(batch)) },
  });
}
</script>

<template>
  <div class="flex flex-col gap-4 p-4 bg-white rounded-xl">
    <div class="flex flex-wrap gap-2 justify-between items-end">
      <div>
        <h1 class="text-lg font-semibold text-ink">Change requests waiting for review</h1>
        <p class="text-sm text-ink-muted">
          Requests providers sent to change a service's code, name or price, or to add a service, that are not finalized
          yet. Oldest first. Amber after {{ WAIT_WARN_DAYS }} days, red after {{ WAIT_LATE_DAYS }}.
        </p>
      </div>
      <span v-if="alerts.loaded" class="text-sm font-medium text-ink-muted" role="status">
        {{ alerts.total }} waiting
      </span>
    </div>
    <Table
      :pending="pagination.pending.value"
      :rows="pagination.data.value"
      :headers="{
        head: ['Received', 'Provider / contract', 'Provider reason', 'Lines', 'Waiting', 'actions'],
        row: ['createdAt', 'providerName', 'description', 'lines', 'waiting'],
      }"
      :rowCom="PendingChangeRequestRow"
      :rowComProps="{ openRequest: open }"
      placeholder="Nothing is waiting for review."
    />
  </div>
</template>
