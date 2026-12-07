<!-- Modal component -->
<script setup>
import Button from "@/components/Button.vue";
import { useForm } from "@/components/new_form_builder/useForm";
import NewFormParent from "@/components/NewFormParent.vue";
import { useApiRequest } from "@/composables/useApiRequest";
import { toasted } from "@/utils/utils";
import { useRoute } from "vue-router";
import ServiceForm from "../components/form/ServiceForm.vue";
import { useServiceListStore } from "../store/serviceListStore";
import ModalParent from "@/components/ModalParent.vue";
import { ref, watchEffect } from "vue";
import { getServiceByid, updateService } from "../api/serviceApi.js";
import { closeModal } from "@customizer/modal-x";

const props = defineProps({
  data: Object,
});

const route = useRoute();
const { submit } = useForm("serviceForm");
const serviceStore = useServiceListStore();
const req = useApiRequest();

const service = ref(
  serviceStore.serviceList.find((el) => el.eligibleServiceUuid == props.data) || {}
);

// Fetch service if not in store
watchEffect(() => {
  if (!Object.keys(service.value).length) {
    req.send(
      () => getServiceByid(props.data),
      (res) => {
        if (res.success) {
          service.value = res.data;
        }
      }
    );
  }
});

function updateServiceHandler({ values }) {
  // A service from the provider (hub id): only the price changes, the rest is sent as stored.
  // A service added on the payer: every field can be changed (the server refuses a code already on the contract).
  const fromHub = !!service.value.serviceId;
  const pick = (field) => (fromHub ? service.value[field] : values[field] ?? service.value[field]) || '';
  const payload = {
    itemCode: pick('itemCode'),
    item: pick('item'),
    subCategory: pick('subCategory'),
    category: pick('category'),
    price: values.price || 0,
    payerProviderContractUuid: service.value.payerProviderContractUuid || route.params.id || '',
    status: service.value.status || 'ACTIVE',
    description: pick('description'),
  };


  req.send(
    () => updateService(service.value.eligibleServiceUuid, payload),
    (res) => {
      toasted(res.success, 
        "Service updated successfully",
        res.error || "Failed to update service price"
      );
      
      if (res.success) {
        // Update the store with new price
        serviceStore.update(service.value.eligibleServiceUuid, {
          ...service.value,
          ...(res.data || {}),
          price: values.price,
        });
        closeModal();
      }
    }
  );
}
</script>

<template>
  <ModalParent>
    <NewFormParent
      size="lg"
      class="bg-white rounded-xl shadow-xl"
      title="Update Medical Service"
      subtitle="Modify service details as needed"
    >
      <template #header>
        <div class="px-6 pt-6">
          <h2 class="text-2xl font-bold text-ink">Update Service</h2>
          <p class="text-sm text-ink-subtle mt-1">
            Review and modify the service information
          </p>
        </div>
      </template>

      <div class="px-6 py-4">
        <ServiceForm :services="service" />
      </div>

      <template #bottom>
        <div class="flex justify-end gap-4 p-6 bg-surface-muted rounded-b-xl">
          <Button
            type="secondary"
            class="px-6 py-2 border border-line-strong rounded-lg"
            :disabled="req.pending.value"
          >
            Cancel
          </Button>
          
          <Button
            class="px-6 py-2 bg-primary text-white rounded-lg hover:bg-primary-hover transition-colors"
            :pending="req.pending.value"
            @click.prevent="submit(updateServiceHandler)"
          >
            <template v-if="!req.pending.value">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5 mr-2" viewBox="0 0 20 20" fill="currentColor">
                <path fill-rule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clip-rule="evenodd" />
              </svg>
              Update Service
            </template>
            <span v-else>Updating...</span>
          </Button>
        </div>
      </template>
    </NewFormParent>
  </ModalParent>
</template>

<style scoped>
/* Custom modal animation */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
</style>