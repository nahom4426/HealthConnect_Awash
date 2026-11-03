<script setup>
import { computed, ref } from 'vue';
import ModalParent from "@/components/ModalParent.vue";
import NewFormParent from "@/components/NewFormParent.vue";
import { closeModal } from "@customizer/modal-x";
import Form from "@/components/new_form_builder/Form.vue";
import Button from "@/components/Button.vue";
import { useApiRequest } from "@/composables/useApiRequest";
import PackageSelector from "@/components/PackageSelector.vue";
import { toasted } from '@/utils/utils';
import { addPackages } from '@/features/product_settings/api/coverageApi';
import { useRoute } from 'vue-router';

const apiRequest = useApiRequest();
const selectedPackages = ref([]);
const route = useRoute();
const isReadOnly = computed(() => route.query.pageContext != 'amend');

const props = defineProps({
  data: Object
});

function dependentSumAssured(pkg) {
  return Number(pkg.depSumAssured) || Number(pkg.sumAssured) || 0;
}

function handleSubmit() {
  if (apiRequest.pending.value) return;

  if (isReadOnly.value) {
    toasted(false, "", "Benefits are read-only on amend page");
    return;
  }
  const individual = selectedPackages.value
    .filter((pkg) => pkg.isSelected)
    .filter((pkg) => (pkg.planType || 'Individual_Plan') === 'Individual_Plan');
  // Same amount the payload sends: depSumAssured, or sumAssured when only that came back
  const selected = individual.filter((pkg) => dependentSumAssured(pkg) > 0);

  if (individual.length === 0) {
    toasted(false, "", "Only Individual Plan packages can be saved for dependents");
    return;
  }
  if (selected.length === 0) {
    toasted(false, "", "Enter a sum assured for the selected package");
    return;
  }

  apiRequest.send(
    () => {
      const query = {
        payerInstitutionContractUuid: props.data.payerInstitutionContractUuid,
        insuredUuid: props.data.dependantUuid || props.data.insuredUuid,
        ...(props.data.dependantUuid ? { dependantUuid: props.data.dependantUuid } : {}),
      };

      const payload = selected.map((pkg) => {
        const basePayload = {
          serviceQuotedUuid: props.data.serviceQuotedUuid || null,
          packageUuid: pkg.packageUuid,
          quotationUuid: props.data.quotationUuid || pkg.quotationUuid || null,
          sumAssured: 0,
          depSumAssured: dependentSumAssured(pkg),
          depUsedBenefit: Number(pkg.depUsedBenefit) || Number(pkg.used) || 0,
          usedBenefit: 0,
          excessUsedBenefit: Number(pkg.excessUsedBenefit) || 0,
          excessAllowed: !!pkg.excessAllowed,
          cupPackageUuid: pkg.cupEnabled ? (pkg.cupPackageUuid || null) : null,
          excessAmount:
            pkg.excessAllowed && pkg.excessType === 'amount'
              ? (pkg.excessUnlimited ? 0 : Math.max(1, Number(pkg.allowedAmount) || 1))
              : 0,
          excessPercentage:
            pkg.excessAllowed && pkg.excessType === 'percentage'
              ? (pkg.excessUnlimited ? 0 : Math.max(1, Number(pkg.excessPercentage) || 1))
              : 0,
          excessShareAllowed: !!pkg.excessShareAllowed,
          excessShareAmount: Number(pkg.excessShareAmount) || 0,
          excessSharePercentage: Number(pkg.excessSharePercentage) || 0,
          status: pkg.status || 'ACTIVE',
          planType: pkg.planType || 'Individual_Plan',
          deleted: !!pkg.deleted,
        };

        // Add dependent excess fields for Family Shared and Dependent Shared plans
        if (pkg.planType === 'Family_Shared_Plan' || pkg.planType === 'Dependent_Shared_Plan') {
          basePayload.depExcessAllowed = !!pkg.depExcessAllowed;
          basePayload.depExcessAmount =
            pkg.depExcessAllowed && pkg.depExcessType === 'amount'
              ? (pkg.depExcessUnlimited ? 0 : Math.max(1, Number(pkg.depAllowedAmount) || 1))
              : 0;
          basePayload.depExcessPercentage =
            pkg.depExcessAllowed && pkg.depExcessType === 'percentage'
              ? (pkg.depExcessUnlimited ? 0 : Math.max(1, Number(pkg.depExcessPercentage) || 1))
              : 0;
          basePayload.depCupPackageUuid = pkg.depCupEnabled ? (pkg.depCupPackageUuid || null) : null;
        }

        return basePayload;
      });

      return addPackages(query, payload);
    },
    (res) => {
      if (res.success) {
        toasted(res.success, "Packages added to dependent successfully!", res.error);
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
      title="Add Benefit Packages to Dependent"
      subtitle="Select packages and set sum assured for this dependent"
    >
      <div class="overflow-y-auto overflow-x-hidden form-scrollbar">
        <Form
          class="p-6 space-y-6"
          id="dependentPackagesForm"
          v-slot="{ submit }"
          @submit.prevent="handleSubmit"
        >
          <PackageSelector
            v-model="selectedPackages"
            validation="required"
            :insuredPersonUuid="data.insuredUuid"
            :dependantUuid="data.dependantUuid"
            :memberGender="data.gender"
            :internalScroll="false"
            :readOnly="isReadOnly"
          />

          <div class="flex gap-3 justify-end pt-4 border-t">
            <Button
              type="button"
              
              @click="closeModal"
              class="p-2 bg-white border border-primary"
            >
              Cancel
            </Button>
            <Button
              type="primary"
              html-type="submit"
              v-if="!isReadOnly"
              :pending="apiRequest.pending.value"
              class="p-2 pt-4 text-white bg-primary"
            >
              Save Packages
            </Button>
          </div>
        </Form>
      </div>
    </NewFormParent>
  </ModalParent>
</template>
