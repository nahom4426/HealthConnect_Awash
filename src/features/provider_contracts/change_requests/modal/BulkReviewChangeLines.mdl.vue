<script setup>
// Approve or reject many lines of a provider change request with one decision.
// data: { batchUuid, lines: [line...], decision: "APPROVED" | "REJECTED" }
// Closes with the updated lines, or nothing when cancelled.
import { computed, ref } from "vue";
import { closeModal } from "@customizer/modal-x";
import ModalParent from "@/components/ModalParent.vue";
import Button from "@/components/Button.vue";
import { useApiRequest } from "@/composables/useApiRequest";
import { toasted } from "@/utils/utils";
import { reviewChangeLines } from "../api/changeRequestApi";
import { isAdd, lineDiffs, todayBusinessDate, toEffectiveInstant } from "../utils/changeRequest";

const props = defineProps({
  data: { type: Object, default: () => ({}) },
});

const lines = computed(() => props.data?.lines || []);
const approving = computed(() => props.data?.decision !== "REJECTED");
const count = computed(() => lines.value.length);
const addCount = computed(() => lines.value.filter(isAdd).length);
const priceChangeCount = computed(
  () => lines.value.filter((l) => !isAdd(l) && lineDiffs(l).find((d) => d.field === "PRICE")?.changed).length,
);
const alreadyDecided = computed(() => lines.value.filter((l) => l.status && l.status !== "PENDING").length);

const today = todayBusinessDate();
const startDate = ref("");
const rejectionReason = ref("");
const touched = ref(false);

const reasonError = computed(() =>
  !approving.value && touched.value && !rejectionReason.value.trim() ? "Give the provider a reason." : "",
);
const dateError = computed(() => (startDate.value && startDate.value < today ? "The date can't be in the past." : ""));

const req = useApiRequest();

function submit() {
  touched.value = true;
  if (reasonError.value || dateError.value) return;
  if (!approving.value && !rejectionReason.value.trim()) return;

  const body = {
    itemUuids: lines.value.map((l) => l.itemUuid),
    status: approving.value ? "APPROVED" : "REJECTED",
    ...(approving.value && startDate.value ? { approvedEffectiveDate: toEffectiveInstant(startDate.value) } : {}),
    ...(!approving.value ? { rejectionReason: rejectionReason.value.trim() } : {}),
  };

  req.send(
    () => reviewChangeLines(props.data.batchUuid, body),
    (res) => {
      if (!res.success) return; // the error is already shown as a toast
      const n = count.value;
      toasted(true, `${n} line${n === 1 ? "" : "s"} ${approving.value ? "approved" : "rejected"}`);
      closeModal(Array.isArray(res.data) ? res.data : []);
    },
  );
}

const field =
  "w-full px-3 h-10 text-sm rounded-lg border bg-white border-line text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";
</script>

<template>
  <ModalParent>
    <form class="w-[min(34rem,100vw-2rem)] bg-white rounded-2xl" novalidate @submit.prevent="submit">
      <div class="px-6 pt-6 pb-4 border-b border-line">
        <h2 class="text-lg font-semibold text-ink">
          {{ approving ? "Approve" : "Reject" }} {{ count }} line{{ count === 1 ? "" : "s" }}
        </h2>
        <p class="mt-1 text-sm text-ink-subtle">Each line is {{ approving ? "approved" : "rejected" }} as a whole.</p>
      </div>

      <div class="flex flex-col gap-4 px-6 py-5">
        <ul class="flex flex-col gap-1 text-sm text-ink-muted">
          <li v-if="priceChangeCount">{{ priceChangeCount }} with a price change</li>
          <li v-if="addCount">{{ addCount }} new service{{ addCount === 1 ? "" : "s" }}</li>
          <li v-if="alreadyDecided">
            {{ alreadyDecided }} already decided; this replaces {{ alreadyDecided === 1 ? "that decision" : "those decisions" }}
          </li>
        </ul>

        <template v-if="approving">
          <p class="text-sm text-ink-muted">
            On finalize, these services take the requested code, name and price (new services are added).
          </p>
          <div v-if="priceChangeCount">
            <label for="bulk-start" class="block mb-1 text-xs font-medium text-ink-muted">New prices start on (optional)</label>
            <input id="bulk-start" v-model="startDate" type="date" :min="today" :class="field" :aria-invalid="!!dateError" />
            <p v-if="dateError" class="mt-1 text-xs text-error-strong">{{ dateError }}</p>
            <p v-else class="mt-1 text-xs text-ink-subtle">
              Leave empty to use each line's requested date, or the day you finalize.
            </p>
          </div>
        </template>

        <div v-else>
          <label for="bulk-reason" class="block mb-1 text-xs font-medium text-ink-muted">Reason for the provider (same for all)</label>
          <textarea
            id="bulk-reason"
            v-model="rejectionReason"
            rows="3"
            maxlength="500"
            placeholder="e.g. Not in the agreed 2027 tariff"
            class="py-2 w-full text-sm rounded-lg border px-3 bg-white border-line text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            :aria-invalid="!!reasonError"
            @blur="touched = true"
          />
          <p v-if="reasonError" class="mt-1 text-xs text-error-strong">{{ reasonError }}</p>
          <p v-else class="mt-1 text-xs text-ink-subtle">On finalize the provider sees this reason and adopts your current values.</p>
        </div>
      </div>

      <div class="flex gap-2 justify-end px-6 py-4 border-t bg-surface-muted border-line rounded-b-2xl">
        <Button type="secondary" html-type="button" :disabled="req.pending.value" @click="closeModal()">Cancel</Button>
        <Button :type="approving ? 'primary' : 'danger'" html-type="submit" :pending="req.pending.value">
          {{ approving ? "Approve" : "Reject" }} {{ count }} line{{ count === 1 ? "" : "s" }}
        </Button>
      </div>
    </form>
  </ModalParent>
</template>
