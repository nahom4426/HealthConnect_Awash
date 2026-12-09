<script setup>
import { ref, computed, onMounted, watch, nextTick } from "vue";
import { useRouter, useRoute } from "vue-router";
import Table from "@/components/Table.vue";
import DefaultPage from "@/components/DefaultPage.vue";
import { Status } from "@/types/interface";
import Button from "@/components/Button.vue";
import Input from "@/components/new_form_elements/Input.vue";
import ModalFormSubmitButton from "@/components/new_form_builder/ModalFormSubmitButton.vue";
import { formatCurrency, toasted } from "@/utils/utils";
import { useApiRequest } from "@/composables/useApiRequest";
import { requestCashClaim } from "@/features/claim/api/cashCreditApi";
import SearchSelect from "@/components/SearchSelect.vue";
import { getInstitutionsPolicyByStatus } from "@/features/institutions/api/institutionApi";
import { getActiveContracts } from "@/features/provider_contracts/api/contractApi";
import GenerateCashCreditClaimDataProvider from "@/features/claim/components/GenerateCashCreditClaimDataProvider.vue";
import { useRequestdClaims } from "@/features/claim/store/requestedCreditClaimStore";
import CreateCashClaimTableRow from "../component/CreateCashClaimTableRow.vue";

const router = useRouter();
const route = useRoute();

// Cash claims are created per institution; credit claims (/create_credit_claims) per provider
const isCredit = computed(() => route.meta?.serviceType === "CREDIT");

const dataProvider = ref(null);

/* ----- reactive state (kept logic) ----- */
const contractUuid = ref(null);
const providerUuid = ref(null);
const providerName = ref("");
const institutionUuid = ref("");
const institutionName = ref("");
const itemType = computed(() => (isCredit.value ? "" : "SERVICE")); // credit: services and drugs
const serviceType = computed(() => (isCredit.value ? "CREDIT" : "CASH"));
const isGenerating = ref(false);
const isSubmitting = ref(false);
const hasGenerated = ref(false);
const searchTerm = ref("");
const selectedClaims = ref([]);
const allClaims = ref([]);
const comment = ref("");
const selectedContract = ref(null);
const sortBy = ref('insuredName');
const sortDirection = ref('asc');
// Local calendar dates (toISOString is UTC, which is "yesterday" before 03:00 in Ethiopia)
function localISODate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const now = new Date();
// Same day last month, clamped to that month's length (31 Mar -> 28/29 Feb, not 3 Mar)
const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
lastMonth.setDate(Math.min(now.getDate(), new Date(now.getFullYear(), now.getMonth(), 0).getDate()));
const fromDate = ref(localISODate(lastMonth));
const toDate = ref(localISODate(now));

/* request helper */
const requestClaimReq = useApiRequest();

/* computed guards */
// Credit claims are per provider AND institution; cash claims per institution
const isReadyToGenerate = computed(() =>
  isCredit.value ? !!contractUuid.value && !!institutionUuid.value : !!institutionUuid.value
);

// Generation takes every not-claimed service in the range, not just the first page
const GENERATE_PAGE = { page: 1, limit: 10000 };

// Query for the not-claimed services: by provider contract + institution (credit) or institution (cash)
const queryParams = computed(() =>
  isCredit.value
    ? { ...GENERATE_PAGE, contractUuid: contractUuid.value, providerUuid: providerUuid.value, institutionUuid: institutionUuid.value, itemType: itemType.value, serviceType: serviceType.value, fromDate: fromDate.value, toDate: toDate.value }
    : { ...GENERATE_PAGE, institutionUuid: institutionUuid.value, itemType: itemType.value, serviceType: serviceType.value, fromDate: fromDate.value, toDate: toDate.value }
);

function handleProviderSelect(row) {
  contractUuid.value = row?.payerProviderContractUuid || null;
  providerUuid.value = row?.providerUuid || null;
  providerName.value = row?.providerName || row?.contractName || "";
}
const isReadyToSubmit = computed(() => selectedClaims.value.length > 0);

// Backend validates totalAmount against the sum of the services' claimableAmount
const totalClaimable = computed(() =>
  selectedClaims.value.reduce((sum, claim) => sum + (parseFloat(claim.claimableAmount) || 0), 0)
);

/* ----- selection handlers ----- */
function handleInstitutionSelect(inst) {
  institutionUuid.value = inst?.institutionUuid || "";
  institutionName.value = inst?.institutionName || "";

  if (!inst) {
    institutionUuid.value = "";
    institutionName.value = "";
  }
}

/* ----- generate & submit ----- */
const claimStore = useRequestdClaims();

const generateClaimsFromProvider = async () => {
  if (!isReadyToGenerate.value) return;
  if (!dataProvider.value?.send) return;

  isGenerating.value = true;
  try {
    await dataProvider.value.send();
    // wait for data provider watcher to map pagination.data -> store
    await nextTick();
    const claimsData = claimStore.requestedClaims || [];
    if (claimsData.length > 0) {
      selectedClaims.value = [...claimsData];
    }
    hasGenerated.value = true;
  } catch (err) {
    console.error("Generate failed:", err);
    toasted(false, "Failed to generate claims");
  } finally {
    isGenerating.value = false;
  }
};

const generateClaims = async (send) => {
  if (!isReadyToGenerate.value) return;
  isGenerating.value = true;
  try {
    // Call send to fetch data from API (it updates the store)
    await send();
    // wait for data provider watcher to map pagination.data -> store
    await nextTick();
    
    // Get claims from the store (where send() puts them)
    const claimsData = claimStore.requestedClaims || [];
    
    if (claimsData.length > 0) {
      selectedClaims.value = [...claimsData];
    } else {
      console.warn('⚠️ No claims found in store');
    }
    hasGenerated.value = true;
  } catch (err) {
    console.error("Generate failed:", err);
    toasted(false, "Failed to generate claims");
  } finally {
    isGenerating.value = false;
  }
};

const submitClaims = async () => {
  
  if (!isReadyToSubmit.value || isSubmitting.value) {
    return;
  }
  isSubmitting.value = true;
  try {
    
    const first = selectedClaims.value?.[0] || {};
    const derivedContractUuid =
      contractUuid.value ||
      first?.contractUuid ||
      first?.payerProviderContractUuid ||
      first?.payerProviderContractUuidRequest;

    const derivedProviderUuid =
      providerUuid.value ||
      first?.providerUuid ||
      first?.providerUUID ||
      first?.providerId;

    // Credit claims are per provider and institution: the chosen institution, else the rows' shared one
    const rowInstitutions = [...new Set(selectedClaims.value.map((c) => c?.institutionUuid).filter(Boolean))];
    if (isCredit.value && rowInstitutions.length > 1) {
      toasted(false, "", "These services belong to more than one institution. Generate the claim per institution.");
      return;
    }
    const derivedInstitutionUuid = isCredit.value
      ? institutionUuid.value || rowInstitutions[0]
      : institutionUuid.value ||
        first?.institutionUuid ||
        first?.institutionUUID ||
        first?.institutionId;

    // Build the payload with correct structure
    const payload = {
      institutionUuid: derivedInstitutionUuid,
      contractUuid: derivedContractUuid,
      providerUuid: derivedProviderUuid,
      claimFromDate: fromDate.value || undefined,
      claimToDate: toDate.value || undefined,
      totalAmount: totalClaimable.value,
      serviceType: serviceType.value,
      serviceProvidedUuid: selectedClaims.value.map(claim => claim.serviceProvidedUuid)
    };

    Object.keys(payload).forEach((k) => {
      if (payload[k] === undefined) delete payload[k];
    });


    await requestClaimReq.send(
      () => requestCashClaim(payload),
      res => {
        if (res.success) {
          toasted(true, 'Request Created Successfully');
          selectedClaims.value = [];
          comment.value = "";
          hasGenerated.value = false;
          providerUuid.value = null;
          providerName.value = "";
          contractUuid.value = null;
          selectedContract.value = null;
          institutionUuid.value = "";
          institutionName.value = "";
          router.push('/process_claims');
        }
      }
    );
  } catch (error) {
    console.error("Submit failed:", error);
    toasted(false, error?.message || "Failed to submit claims");
  } finally {
    isSubmitting.value = false;
  }
};

/* remove claim */
const removeClaim = (claimUuid) => {
  
  const beforeLength = selectedClaims.value.length;
  
  // Log each claim's serviceProvidedUuid to debug
  selectedClaims.value.forEach((c, idx) => {
  });
  
  // Filter out the claim
  selectedClaims.value = selectedClaims.value.filter(c => {
    const keep = c.serviceProvidedUuid !== claimUuid;
    return keep;
  });
  
  const afterLength = selectedClaims.value.length;
  
  // Force Vue to detect the change
  selectedClaims.value = [...selectedClaims.value];
};

/* filtered and sorted claims */
const filteredAndSortedClaims = computed(() => {
  
  if (!selectedClaims.value || selectedClaims.value.length === 0) {
    return [];
  }
  
  let filtered = [...selectedClaims.value];
  
  // Apply search filter
  if (searchTerm.value && searchTerm.value.trim()) {
    const search = searchTerm.value.toLowerCase().trim();
    
    filtered = filtered.filter(claim => {
      const insuredMatch = claim.insuredName?.toLowerCase().includes(search);
      const dependantMatch = claim.dependantName?.toLowerCase().includes(search);
      const providerMatch = claim.providerName?.toLowerCase().includes(search);
      const institutionMatch = claim.institutionName?.toLowerCase().includes(search);
      
      const matches = insuredMatch || dependantMatch || providerMatch || institutionMatch;
      
      if (matches) {
      }
      return matches;
    });
  }
  
  // Apply sorting
  const sorted = [...filtered].sort((a, b) => {
    let aVal = a[sortBy.value];
    let bVal = b[sortBy.value];
    
    if (aVal === undefined || bVal === undefined) return 0;
    if (typeof aVal === 'string') {
      aVal = aVal.toLowerCase();
      bVal = bVal.toLowerCase();
    }
    
    return sortDirection.value === 'asc' 
      ? aVal > bVal ? 1 : aVal < bVal ? -1 : 0
      : aVal < bVal ? 1 : aVal > bVal ? -1 : 0;
  });
  
  return sorted;
});

/* handle sorting */
function handleSort({ column, direction }) {
  sortBy.value = column;
  sortDirection.value = direction;
}

/* --- lifecycle --- */
onMounted(() => {
  if (typeof route.query?.institutionUuid === 'string' && route.query.institutionUuid) {
    institutionUuid.value = route.query.institutionUuid;
  }
  if (typeof route.query?.institutionName === 'string' && route.query.institutionName) {
    institutionName.value = route.query.institutionName;
  }
  // Credit: provider pre-selected by the manual entry page's "Submit & Create Claims"
  if (isCredit.value && typeof route.query?.contractUuid === 'string' && route.query.contractUuid) {
    contractUuid.value = route.query.contractUuid;
    providerUuid.value = typeof route.query.providerUuid === 'string' ? route.query.providerUuid || null : null;
    providerName.value = typeof route.query.providerName === 'string' ? route.query.providerName : "";
  }

  if (route.query?.autoGenerate === '1') {
    nextTick(() => {
      generateClaimsFromProvider();
    });
  }
  // optionally, preload providers
  // loadProviders();
});

/* watch selectedClaims for debugging */
watch(selectedClaims, (newVal) => {
}, { deep: true });
</script>

<template>
  <GenerateCashCreditClaimDataProvider 
  ref="dataProvider"
    :params="queryParams"
    :auto="false"
  >
    <template #default="{ claims, pending, search, send }">
      <DefaultPage :hideSearch="true">
        <!-- FILTER HEADER -->
        <template #header v-if="!hasGenerated">
          <div class="p-4 bg-white rounded-lg border border-line shadow-sm">
            <div class="flex flex-col gap-4 md:flex-row md:items-end">
              <!-- Provider (credit claims) -->
              <div v-if="isCredit" class="flex-1 min-w-0">
                <label class="block mb-2 text-sm font-medium text-ink-muted">Provider</label>
                <SearchSelect
                  v-model="providerName"
                  placeholder="Search provider..."
                  :searchCb="(data) => getActiveContracts({ ...data, status: Status.ACTIVE })"
                  :selectCb="handleProviderSelect"
                  :option="{ label: 'providerName', value: 'payerProviderContractUuid' }"
                />
              </div>

              <!-- Institution (cash claims; credit claims are per provider and institution too) -->
              <div class="flex-1 min-w-0">
                <label class="block mb-2 text-sm font-medium text-ink-muted">Institution</label>
                <SearchSelect
                  v-model="institutionName"
                  placeholder="Search institution..."
                  :searchCb="(data) => getInstitutionsPolicyByStatus({ ...data, status: Status.ACTIVE })"
                  :selectCb="handleInstitutionSelect"
                  :option="{ label: 'institutionName', value: 'institutionUuid' }"
                />
              </div>

              <!-- From date -->
              <div class="w-full md:w-48">
                <Input
                  v-model="fromDate"
                  label="From"
                  name="fromDate"
                  :attributes="{ type: 'date', placeholder: 'Start date' }"
                />
              </div>

              <!-- To date -->
              <div class="w-full md:w-48">
                <Input
                  v-model="toDate"
                  label="To"
                  name="toDate"
                  :attributes="{ type: 'date', placeholder: 'End date', min: fromDate }"
                />
              </div>

              <!-- Generate CTA -->
              <div class="flex items-center w-full md:w-auto">
                <ModalFormSubmitButton
                  :pending="isGenerating"
                  btn-text="Generate Claims"
                  :disabled="!isReadyToGenerate"
                  :title="!isReadyToGenerate ? (isCredit ? 'Please select provider and institution' : 'Please select institution') : ''"
                  @click="generateClaims(send)"
                  class="w-full md:w-auto"
                />
              </div>
            </div>
          </div>
        </template>

        <!-- RESULTS -->
        <div v-if="hasGenerated" class="space-y-6">
          <!-- summary -->
          <div class="p-4 bg-white rounded-lg border border-line shadow-sm">
            <div class="gap-4 md:flex md:items-center md:justify-between">
              <div>
                <h3 class="text-lg font-semibold text-ink">{{ isCredit ? "Credit Claims" : "Cash Claims" }}</h3>
                <div v-if="isCredit && providerName" class="p-2 mt-2 rounded border bg-primary/5 border-primary/20">
                  <p class="text-sm text-primary-hover"><strong>Provider:</strong> {{ providerName }}</p>
                </div>
                <div v-if="institutionName" class="p-2 mt-2 bg-primary/5 rounded border border-primary/20">
                  <p class="text-sm text-primary-hover"><strong>Institution:</strong> {{ institutionName }}</p>
                </div>
              </div>
              <div class="p-2 mt-2 rounded border border-primary/20 bg-primary-50">
                <p class="mt-1 text-sm text-ink-muted">{{ fromDate }} → {{ toDate }}</p>
                <p class="mt-1 text-sm text-ink-subtle">{{ selectedClaims.length }} of {{ claims?.length || 0 }} claims selected</p>
              </div>
              <div class="flex gap-3 items-center px-4 py-3 mt-2 rounded-xl border border-primary/20 bg-primary/5">
                <span class="flex justify-center items-center w-10 h-10 text-white rounded-lg bg-primary shrink-0" aria-hidden="true">
                  <svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M9 7h6m0 10v-3m-3 3v-6m-3 6v-1m6-9a2 2 0 012 2v10a2 2 0 01-2 2H7a2 2 0 01-2-2V7a2 2 0 012-2h2" /></svg>
                </span>
                <div>
                  <p class="text-xs font-semibold tracking-wide uppercase text-primary-hover">Total Claimable</p>
                  <p class="text-xl font-bold tabular-nums text-ink">ETB {{ formatCurrency(totalClaimable) }}</p>
                </div>
              </div>
              <div class="flex gap-3 items-center mt-4 md:mt-0">
                <Button type="secondary" @click="() => { hasGenerated = false; selectedClaims = []; }">Back to Filter</Button>
                <ModalFormSubmitButton
                  :pending="isSubmitting"
                  :btn-text="`Submit ${selectedClaims.length} Claims`"
                  :disabled="!isReadyToSubmit"
                  :title="!isReadyToSubmit ? 'Please select claims and add a comment' : ''"
                  @click="submitClaims"
                />
              </div>
            </div>
          </div>

          <!-- table -->
          <div class="p-4 bg-white rounded-lg border border-line shadow-sm">
            <div class="mb-4">
              <Input
                v-model="searchTerm"
                label="Search Claims"
                name="searchClaims"
                :attributes="{
                  placeholder: 'Search by insured name, provider, service type...',
                  type: 'text'
                }"
              />
            </div>
            
            <Table
              :pending="pending"
              :rowCom="CreateCashClaimTableRow"
              :headers="{
                head: [
           
                  'Insured Name',
                  'Provider',
                  'Institution',
                  'Item Type',
                  'Items',
                  'Extra Amount',
                  'Amount',
                  'Status',
                  'Provided Date',
                  'Actions'
                ],
                row: [
                  'insuredName',
                  'providerName',
                  'institutionName',
                  'itemType',
                  'providedItems',
                  'extraAmount',
                  'claimableAmount',
                  'status',
                  'providedDate',
                ]
              }"
              :sortable="true"
              :sortBy="sortBy"
              :sortDirection="sortDirection"
              :sortableColumns="['insuredName', 'providerName', 'itemType', 'claimableAmount', 'status', 'providedDate']"
              @sort="handleSort"
              :cells="{
                onView: (row) => {
                  // Just log for now - all claims are auto-selected
                }
              }"
              :rows="filteredAndSortedClaims"
              @remove="removeClaim"
            />
          </div>
        </div>

        <!-- EMPTY / PROMPT -->
        <div v-else class="flex flex-col gap-4 justify-center items-center p-12 bg-white rounded-lg border border-line border-dashed">
          <div class="flex justify-center items-center w-16 h-16 bg-surface-muted rounded-full">
            <svg class="w-8 h-8 text-ink-subtle" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m0 0h6"></path>
            </svg>
          </div>
          <div class="text-center">
            <p class="text-lg font-medium text-ink-muted">Select Institution</p>
            <p class="mt-1 text-sm text-ink-subtle">Choose an institution to generate cash claims</p>
          </div>
        </div>
      </DefaultPage>
    </template>
  </GenerateCashCreditClaimDataProvider>
</template>

<style scoped>
/* small helpers */
button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

/* ensure dropdown sits above other panels */
.relative .absolute.z-50 {
  z-index: 9999;
}

/* responsive tweaks */
@media (max-width: 768px) {
  /* Make summary actions full width on mobile */
  .md\\:flex .md\\:items-center .md\\:justify-between {
    gap: 1rem;
  }
}
</style>
