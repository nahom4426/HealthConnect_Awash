<script setup>
// "Change Requests" tab of a contract's Services page: the provider's change requests, newest first.
import { watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import Table from "@/components/Table.vue";
import { usePagination } from "@/composables/usePagination";
import { getChangeRequests } from "../api/changeRequestApi";
import ChangeRequestRow from "./ChangeRequestRow.vue";

const props = defineProps({
  // Bumped by the parent page to reload the list.
  refetch: { type: Number, default: 0 },
});

const route = useRoute();
const router = useRouter();

// No store: the list belongs to this contract only, so nothing stale shows when switching contracts.
const pagination = usePagination({
  perPage: 25,
  cb: ({ page, limit }) => getChangeRequests(route.params.id, { page, limit }),
});

watch(
  () => props.refetch,
  () => pagination.send(),
);

// Let the page keep its "waiting for review" badge in step with what this list shows.
const emit = defineEmits(["pending-count"]);
watch(
  () => pagination.data.value,
  (rows) => emit("pending-count", (rows || []).filter((b) => b?.status === "PENDING_REVIEW").length),
);

function open(batch) {
  const { id, providerUuid, providerName } = route.params;
  router.push({
    path: `/active_contract/services/${id}/${providerUuid}/change-requests/${batch.priceNegotiationUuid}`,
    query: providerName ? { providerName } : {},
    // Shown at once on the detail page; it's re-fetched there as well.
    state: { changeRequestBatch: JSON.parse(JSON.stringify(batch)) },
  });
}
</script>

<template>
  <div class="flex flex-col gap-3">
    <p class="text-sm text-ink-muted">
      Requests the provider sent to change a service's code, name or price, or to add a new service. Open one to approve or
      reject each line, then finalize it.
    </p>
    <Table
      :pending="pagination.pending.value"
      :rows="pagination.data.value"
      :headers="{
        head: ['Received', 'Provider reason', 'Status', 'Lines', 'actions'],
        row: ['createdAt', 'description', 'status', 'lines'],
      }"
      :rowCom="ChangeRequestRow"
      :rowComProps="{ openRequest: open }"
      placeholder="No change requests from this provider yet."
    />
  </div>
</template>
