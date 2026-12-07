<script setup>
// Approve or reject one line of a provider change request, as a whole.
// data: { line, decision: "APPROVED" | "REJECTED" }. Closes with the updated line, or nothing when cancelled.
import { computed, ref } from "vue";
import { closeModal } from "@customizer/modal-x";
import ModalParent from "@/components/ModalParent.vue";
import Button from "@/components/Button.vue";
import { useApiRequest } from "@/composables/useApiRequest";
import { toasted } from "@/utils/utils";
import { reviewChangeLine } from "../api/changeRequestApi";
import {
  formatDate,
  formatPrice,
  isAdd,
  lineDiffs,
  todayBusinessDate,
  toBusinessDate,
  toEffectiveInstant,
} from "../utils/changeRequest";

const props = defineProps({
  data: { type: Object, default: () => ({}) },
});

const line = computed(() => props.data?.line || {});
const approving = computed(() => props.data?.decision !== "REJECTED");
const diffs = computed(() => lineDiffs(line.value));
const priceChanges = computed(() => !isAdd(line.value) && diffs.value.find((d) => d.field === "PRICE")?.changed);

const today = todayBusinessDate();
// Default the start date to the one the provider asked for, when it's still ahead.
const requested = toBusinessDate(line.value.requestedEffectiveDate);
const startDate = ref(requested && requested > today ? requested : "");
const rejectionReason = ref(line.value.status === "REJECTED" ? line.value.rejectionReason || "" : "");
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

  const body = approving.value
    ? {
        status: "APPROVED",
        ...(priceChanges.value && startDate.value ? { approvedEffectiveDate: toEffectiveInstant(startDate.value) } : {}),
      }
    : { status: "REJECTED", rejectionReason: rejectionReason.value.trim() };

  req.send(
    () => reviewChangeLine(line.value.itemUuid, body),
    (res) => {
      if (!res.success) return; // the error is already shown as a toast
      toasted(true, approving.value ? "Line approved" : "Line rejected");
      closeModal(res.data || { ...line.value, status: body.status });
    },
  );
}

const field =
  "w-full px-3 h-10 text-sm rounded-lg border bg-white border-line text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20";
</script>

<template>
  <ModalParent>
    <form class="w-[min(36rem,100vw-2rem)] bg-white rounded-2xl" novalidate @submit.prevent="submit">
      <div class="px-6 pt-6 pb-4 border-b border-line">
        <h2 class="text-lg font-semibold text-ink">
          {{ approving ? "Approve" : "Reject" }} {{ isAdd(line) ? "new service" : "change" }}
        </h2>
        <p class="mt-1 text-sm text-ink-subtle">
          {{ line.requestedItemName || line.currentItemName || "Service" }}
          <span v-if="line.generatedServiceId" class="text-ink-subtle">· {{ line.generatedServiceId }}</span>
        </p>
      </div>

      <div class="flex flex-col gap-4 px-6 py-5">
        <!-- What the decision means -->
        <div class="overflow-x-auto rounded-xl border border-line">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-xs text-left border-b bg-surface-muted text-ink-subtle border-line">
                <th scope="col" class="px-3 py-2 font-medium">Field</th>
                <th v-if="!isAdd(line)" scope="col" class="px-3 py-2 font-medium">Now</th>
                <th scope="col" class="px-3 py-2 font-medium">{{ isAdd(line) ? "New service" : "Requested" }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in diffs" :key="d.field" class="border-b last:border-0 border-line">
                <th scope="row" class="px-3 py-2 font-medium text-left text-ink-muted">{{ d.label }}</th>
                <td v-if="!isAdd(line)" class="px-3 py-2 text-ink-muted" :class="d.isPrice ? 'tabular-nums' : ''">
                  {{ d.isPrice ? formatPrice(d.current) : d.current || "—" }}
                </td>
                <td class="px-3 py-2" :class="[d.changed ? 'font-semibold text-ink' : 'text-ink-muted', d.isPrice ? 'tabular-nums' : '']">
                  {{ d.isPrice ? formatPrice(d.requested) : d.requested || "—" }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <template v-if="approving">
          <p class="text-sm text-ink-muted">
            <template v-if="isAdd(line)">
              On finalize, this service is added to the contract at {{ formatPrice(line.requestedPrice) }}.
            </template>
            <template v-else>
              On finalize, the eligible service takes the requested code, name and price, plus the category, subcategory
              and description sent with it.
            </template>
          </p>
          <div v-if="priceChanges">
            <label for="review-start" class="block mb-1 text-xs font-medium text-ink-muted">New price starts on (optional)</label>
            <input id="review-start" v-model="startDate" type="date" :min="today" :class="field" :aria-invalid="!!dateError" />
            <p v-if="dateError" class="mt-1 text-xs text-error-strong">{{ dateError }}</p>
            <p v-else class="mt-1 text-xs text-ink-subtle">
              Leave empty to start on the day you finalize.
              <template v-if="line.requestedEffectiveDate"> The provider asked for {{ formatDate(line.requestedEffectiveDate) }}.</template>
            </p>
          </div>
        </template>

        <div v-else>
          <label for="review-reason" class="block mb-1 text-xs font-medium text-ink-muted">Reason for the provider</label>
          <textarea
            id="review-reason"
            v-model="rejectionReason"
            rows="3"
            maxlength="500"
            placeholder="e.g. Not covered by the policy"
            class="py-2 w-full text-sm rounded-lg border px-3 bg-white border-line text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            :aria-invalid="!!reasonError"
            @blur="touched = true"
          />
          <p v-if="reasonError" class="mt-1 text-xs text-error-strong">{{ reasonError }}</p>
          <p v-else class="mt-1 text-xs text-ink-subtle">
            Nothing changes on your side. On finalize the provider sees this reason and adopts your current values.
          </p>
        </div>
      </div>

      <div class="flex gap-2 justify-end px-6 py-4 border-t bg-surface-muted border-line rounded-b-2xl">
        <Button type="secondary" html-type="button" :disabled="req.pending.value" @click="closeModal()">Cancel</Button>
        <Button :type="approving ? 'primary' : 'danger'" html-type="submit" :pending="req.pending.value">
          {{ approving ? "Approve line" : "Reject line" }}
        </Button>
      </div>
    </form>
  </ModalParent>
</template>
