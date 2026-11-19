<script setup>
import Table from "@/components/Table.vue";
import { formatCurrency, secondDateFormat } from "@/utils/utils";
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import DefaultPage from "@/components/DefaultPage.vue";
import { getActiveContracts } from "@/features/provider_contracts/api/contractApi";
import { getInstitutionsPolicyByStatus } from "@/features/institutions/api/institutionApi";
import { Status } from "@/types/interface";
import SearchSelect from "@/components/SearchSelect.vue";
import FilterOnDetector from "@/components/FilterOnDetector.vue";
import Button from "@/components/Button.vue";
import { openModal } from "@customizer/modal-x";

// 👇 import your detail component
import CreditClaimDetail from "./CreditClaimDetail.vue";
import CreditClaimTableRow from "../../components/CreditClaimTableRow.vue";
import CreditClaimDataProvider from "../../components/CreditClaimDataProvider.vue";

const institutionUuid = ref("");
const contractUuid = ref("");
const itemType = ref(""); // empty by default to show both SERVICE and DRUG
const serviceType= ref("CREDIT"); // default to CREDIT
const fromDate = ref("");
const toDate = ref("");
const dateField = ref("PROVIDED_DATE"); // matches the Claim Date column; CREATED_AT filters by entry date
const claimStatus = ref("");
const draftStatus = ref("");
const source = ref("");
const claimed = ref(""); // "" = all, "true" / "false"
const minAmount = ref("");
const maxAmount = ref("");
const showFilters = ref(false);

const claimStatusOptions = [
  { value: "PENDING", label: "Pending" },
  { value: "PROCESSED", label: "Processed" },
  { value: "CHECKED", label: "Checked" },
  { value: "VERIFIED", label: "Verified" },
  { value: "AUTHORIZED", label: "Authorized" },
  { value: "REJECTION_REQUESTED", label: "Rejection requested" },
  { value: "REJECTED", label: "Rejected" },
  { value: "PAYED", label: "Paid" },
];
const draftStatusOptions = [
  { value: "DRAFT", label: "Draft" },
  { value: "ACTIVE", label: "Active" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "CLOSED", label: "Closed" },
];
const sourceOptions = [
  { value: "MANUAL", label: "Manual" },
  { value: "SYSTEM", label: "System" },
  { value: "PROVIDER_HUB", label: "Provider hub" },
];

function toAmount(value) {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

// The API rejects min > max, so hold both back until the range is valid.
const amountRangeInvalid = computed(() => {
  const min = toAmount(minAmount.value);
  const max = toAmount(maxAmount.value);
  return min !== null && max !== null && min > max;
});
const effectiveMinAmount = computed(() => (amountRangeInvalid.value ? null : toAmount(minAmount.value)));
const effectiveMaxAmount = computed(() => (amountRangeInvalid.value ? null : toAmount(maxAmount.value)));

const activeFilterCount = computed(
  () =>
    [itemType, claimStatus, draftStatus, source, claimed, fromDate, toDate].filter((f) => f.value !== "").length +
    (effectiveMinAmount.value !== null ? 1 : 0) +
    (effectiveMaxAmount.value !== null ? 1 : 0)
);

function clearFilters() {
  itemType.value = "";
  claimStatus.value = "";
  draftStatus.value = "";
  source.value = "";
  claimed.value = "";
  fromDate.value = "";
  toDate.value = "";
  dateField.value = "PROVIDED_DATE";
  minAmount.value = "";
  maxAmount.value = "";
}

const router = useRouter();

// 👇 selected row state
const selectedRow = ref(null);

function viewDetail(row) {
  selectedRow.value = row;
}

// Manual credit services are edited on the full manual-entry page
function editManual(row) {
  if (!row?.serviceProvidedUuid) return;
  router.push({ path: "/credit_claims/manual", query: { edit: String(row.serviceProvidedUuid) } });
}

function goBack() {
  selectedRow.value = null;
}

function handleInstitutionSelect(result) {
  institutionUuid.value = result?.institutionUuid || '';
}
const search = ref("");
function handleContractSelect(result) {
  contractUuid.value = result?.payerProviderContractUuid || '';
}</script>

<template>
<CreditClaimDataProvider 
  :params="{ 
    institutionUuid, 
    contractUuid, 
    itemType,
    serviceType,
    fromDate,
    toDate,
    dateField: fromDate || toDate ? dateField : '',
    claimStatus,
    draftStatus,
    source,
    claimed,
    minAmount: effectiveMinAmount,
    maxAmount: effectiveMaxAmount
  }"
    :search="search"
  :auto="true"
>
    <template #default="{ claims, pending: dataPending, search: paginationSearch, send }">
    <DefaultPage v-model="search" :hideSearch="selectedRow ? true : false">
      <!-- Filter Section -->
      <template #header v-if="!selectedRow">
        <FilterOnDetector :watch="[() => institutionUuid.value, () => contractUuid.value]">
          <SearchSelect
            placeholder="Filter by Institution"
            :searchCb="(data) => getInstitutionsPolicyByStatus({ ...data, status: Status.ACTIVE })"
            :selectCb="handleInstitutionSelect"
            :option="{ label: 'institutionName', value: 'institutionUuid' }"
          />
          <SearchSelect
            placeholder="Filter by Provider / Contract"
            :searchCb="(data) => getActiveContracts({ ...data, status: Status.ACTIVE })"
            :selectCb="handleContractSelect"
            :option="{ label: 'providerName', value: 'payerProviderContractUuid', description: 'contractName' }"
          />
        </FilterOnDetector>
      </template>

      <template #more v-if="!selectedRow">
        <Button type="secondary" @click="router.push('/create_credit_claims')">Create Claims</Button>
        <Button type="primary" @click="router.push('/credit_claims/manual')">
          <svg class="mr-1.5 w-4 h-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12" /></svg>
          Add
        </Button>
        <button 
          @click="showFilters = !showFilters" 
          class="flex gap-2 items-center px-4 h-10 text-sm font-medium text-ink-muted bg-surface-muted rounded-lg border border-line shadow-sm transition-colors hover:bg-surface-muted"
          title="Toggle more filters"
        >
          <svg class="w-4 h-4 text-ink-subtle" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 4a1 1 0 011-1h16a1 1 0 011 1v2.586a1 1 0 01-.293.707l-6.414 5.414a1 1 0 00-.293.707V17l-4 4v-6.586a1 1 0 00-.293-.707L3.293 7.293A1 1 0 013 6.586V4z" />
          </svg>
          Filters
          <span
            v-if="activeFilterCount"
            class="grid place-items-center px-1.5 min-w-5 h-5 text-xs font-semibold text-white rounded-full bg-primary"
          >{{ activeFilterCount }}</span>
        </button>
      </template>

      <!-- Collapsible Additional Filters -->
      <div v-if="showFilters && !selectedRow" class="grid grid-cols-1 gap-4 p-4 mb-4 bg-surface-muted rounded-xl border border-line transition-all sm:grid-cols-2 lg:grid-cols-4">
        <!-- Service Type Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Service Type</label>
          <select 
            v-model="itemType" 
            class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
          >
            <option value="">All Types</option>
            <option value="SERVICE">SERVICE</option>
            <option value="DRUG">DRUG</option>
          </select>
        </div>

        <!-- Claim Status Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Claim Status</label>
          <select v-model="claimStatus" class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent">
            <option value="">All Statuses</option>
            <option v-for="opt in claimStatusOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>

        <!-- Draft Status Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Draft Status</label>
          <select v-model="draftStatus" class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent">
            <option value="">All Draft Statuses</option>
            <option v-for="opt in draftStatusOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>

        <!-- Source Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Source</label>
          <select v-model="source" class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent">
            <option value="">All Sources</option>
            <option v-for="opt in sourceOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
          </select>
        </div>

        <!-- Claimed Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Claimed</label>
          <select v-model="claimed" class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent">
            <option value="">All</option>
            <option value="true">Claimed</option>
            <option value="false">Not claimed</option>
          </select>
        </div>

        <!-- Min / Max Amount Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Min Amount (ETB)</label>
          <input type="number" min="0" step="0.01" v-model.lazy="minAmount" placeholder="Any" class="px-3 h-10 text-sm bg-white rounded-lg border border-line focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent" />
        </div>
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Max Amount (ETB)</label>
          <input type="number" min="0" step="0.01" v-model.lazy="maxAmount" placeholder="Any" class="px-3 h-10 text-sm bg-white rounded-lg border border-line focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent" />
          <p v-if="amountRangeInvalid" class="text-xs text-red-600">Min amount is greater than max amount.</p>
        </div>

        <!-- Date Field Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">Filter Dates By</label>
          <select v-model="dateField" class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent">
            <option value="PROVIDED_DATE">Claim date</option>
            <option value="CREATED_AT">Entry date</option>
          </select>
        </div>

        <!-- From Date Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">From Date</label>
          <input 
            type="date" 
            v-model="fromDate" 
            class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
          />
        </div>

        <!-- To Date Filter -->
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-semibold text-ink-subtle">To Date</label>
          <input 
            type="date" 
            v-model="toDate" 
            class="px-3 h-10 text-sm bg-white rounded-lg border border-line cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
          />
        </div>

        <div class="flex justify-end items-end sm:col-span-2 lg:col-span-4">
          <button
            type="button"
            class="px-4 h-10 text-sm font-medium bg-white rounded-lg border text-ink-muted border-line hover:bg-surface-muted disabled:opacity-50"
            :disabled="!activeFilterCount && dateField === 'PROVIDED_DATE'"
            @click="clearFilters"
          >
            Clear filters
          </button>
        </div>
      </div>

      <!-- Conditional content -->
      <Table
        v-if="!selectedRow"
        :pending="dataPending"
        :rowCom="CreditClaimTableRow"
        :rowComProps="{ showTotal: true }"
        :headers="{
          head: [
            'Insured Name',
            'Provider Name',
            'Institution',
            'Record No.',
            'Services',
            'Total Amount',
            'Status',
            'Claim Date',
            'Actions',
          ],
          row: [
            'fullname',
            'providerName',
            'institutionName',
            'recordNumber',
            'providedItems',
            'amount',
            'status',
            'providedDate',
          ],
        }"
        :cells="{
          onView: viewDetail,
          onEdit: editManual
        }"
        :rows="claims"
      />

      <CreditClaimDetail
        v-else
        :row="selectedRow"
        @back="goBack"
      />
    </DefaultPage>
  </template>
</CreditClaimDataProvider>

</template>
