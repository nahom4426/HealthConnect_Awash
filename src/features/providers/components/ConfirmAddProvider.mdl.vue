<script setup>
import ModalParent from "@/components/ModalParent.vue";
import NewFormParent from "@/components/NewFormParent.vue";
import Button from "@/components/Button.vue";
import { closeModal } from "@customizer/modal-x";
import { useApiRequest } from "@/composables/useApiRequest";
import { useToast } from '@/toast/store/toast';
import { mapContracts } from '@/features/providers/api/providerApi'; // Adjust import path as needed
import icons from "@/utils/icons";
import { toasted } from "@/utils/utils";

const props = defineProps({
  data: {
    type: Object,
    required: true,
    default: () => ({})
  }
});

const { addToast } = useToast();
const api = useApiRequest();
const providerName = props.data?.providerName || 'this provider';
const payerProviderContractUuid = props.data?.payerProviderContractUuid;
const payerInstitutionContractUuid = props.data?.payerInstitutionContractUuid;

function confirmAdd() {
  if (!payerProviderContractUuid || !payerInstitutionContractUuid) return;

  const payload = [{
    payerProviderContractUuid,
    payerInstitutionContractUuid
  }];

  api.send(
    () => mapContracts(payload),
    (res) => {
      if (res.success) {
        window.dispatchEvent(new CustomEvent('provider-mapping-changed', { detail: { action: 'add' } }));
        props.data?.onConfirm?.(res);
        toasted(res.success,"mapped successfully",res.error)
        closeModal({ success: true });
      } else {
        // Handle failure if needed
        console.error(res.message || 'Failed to add provider');
        // toasted(res.success,"mapped successfully",res.error)
      }
    }
  );
}

</script>

<template>
   <div class="flex fixed inset-0 z-[1000] justify-center items-center p-3 sm:p-6 bg-ink/50 backdrop-blur-sm">
  <ModalParent id="confirm-add-provider-modal">
    <NewFormParent
      class="p-2 m-2"
      size="md"
      title="Confirm Add Provider"
      subtitle="Are you sure you want to add this provider?"
    >
      <div class="space-y-6">
        <div class="p-6 bg-gradient-to-r from-primary/5 to-primary/5 rounded-xl border border-primary/10">
          <div class="flex gap-4 items-center">
            <div class="flex justify-center items-center w-12 h-12 bg-primary rounded-lg">
              <i v-html="icons.hospital_building || '🏥'" class="w-6 h-6 text-white"></i>
            </div>
            <div>
              <h3 class="text-lg font-semibold text-ink">{{ providerName }}</h3>
              <p class="text-sm text-ink-muted">This provider will be added to the current contract</p>
            </div>
          </div>
        </div>

        <div class="p-4 bg-warning-soft rounded-lg border border-warning/20">
          <div class="flex gap-3 items-start">
            <div class="mt-0.5 w-5 h-5 text-warning">
              <svg fill="currentColor" viewBox="0 0 20 20">
                <path fill-rule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clip-rule="evenodd"></path>
              </svg>
            </div>
            <div>
              <h4 class="text-sm font-medium text-warning-strong">Please confirm</h4>
              <p class="mt-1 text-sm text-warning-strong">
                This action will map the provider contract to the institution contract. Make sure this is the correct provider you want to add.
              </p>
            </div>
          </div>
        </div>
      </div>

      <template #bottom>
        <div class="flex gap-4 justify-end items-center p-2 m-2 w-full">
          <Button
            @click="closeModal"
            variant="outline"
            class="text-ink-muted border border-line-strong hover:bg-surface-muted"
          >
            Cancel
          </Button>
          
          <Button
            @click="confirmAdd"
            :pending="api.pending.value"
            class="text-white bg-primary hover:bg-primary"
          >
            <i v-html="icons.plus || '+'" class="mr-2 w-4 h-4"></i>
            Add Provider
          </Button>
        </div>
      </template>
    </NewFormParent>
  </ModalParent>
  </div>
</template>