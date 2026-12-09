<!-- CompletedClaimsDetail.vue - Updated with institution name handling -->
<script setup>
import DefaultPage from '@/components/DefaultPage.vue';
import { usePagination } from "@/composables/usePagination";
import { approveClaimProcessedBy, claimProccessed, getRequestedClaimByBatchDetail, updateServiceProvidedClaimStatus, settleClaimPayment } from '../../api/claimApi';
import Table from '@/components/Table.vue';
import { useRoute, useRouter } from 'vue-router';
import { PaymentStatus } from '@/types/interface';
import { formatCurrency, toasted, secondDateFormat } from '@/utils/utils';
import Button from '@/components/Button.vue';
import TableWithCheckBox from '@/components/TableWithCheckBox.vue';
import { ref, onMounted, computed, watch } from 'vue';
import { useApiRequest } from '@/composables/useApiRequest';
import { openModal } from '@customizer/modal-x';
import { useClaimByInstitutionBatch } from '../../store/claimByInstitutionBatchStore';
import CheckProvidedItemsMdl from '../../modal/checkProvidedItems.mdl.vue';
import ClaimDetailTableRow from '../../components/ClaimDetailTableRow.vue';
import { getInstitutionContracts } from '@/features/underwriting/api/underwritingApi';
import { buildProcessingSheet, pickContract, exportProcessingSheetExcel, exportProcessingSheetPdf, printProcessingSheet, sheetSummary, shortPersonName, money } from '../../utils/claimProcessingSheet';
import { useAuthStore } from '@/stores/auth';
import icons from "@/utils/icons";

const router = useRouter();
const route = useRoute();
const authStore = useAuthStore();

// Get institution name from multiple sources with priority
const institutionName = computed(() => {
  // 1. Try to get from route state (passed via router.push or RouterLink)
  if (route.state?.institutionName) {
    return route.state.institutionName;
  }
  
  // 2. Try to get from query params
  if (route.query.institutionName) {
    return route.query.institutionName;
  }
  
  // 3. Try to get from the first claim in the store
  const firstClaim = store.claims?.[0];
  if (firstClaim?.institutionName) {
    return firstClaim.institutionName;
  }
  
  // 4. Try to get from route params (if institution name is in the URL)
  if (route.params.institutionName) {
    return route.params.institutionName;
  }
  
  // 5. Fallback to N/A
  return 'N/A';
});

const batchCode = route.params.batchCode;
const claimUuid = route.params.claimUuid;

const store = useClaimByInstitutionBatch();

const pagination = usePagination({
  store,
  auto: true,
  reset: true,
  perPage: 1000,
  cb: (data) => {
    const query = { ...data, limit: 1000 };
    if (query.search === "" || query.search == null) delete query.search;
    return getRequestedClaimByBatchDetail(query, claimUuid);
  },
});

onMounted(() => {
  if (!store.claims?.length) pagination.send();
});

const checked = ref([]);
const processedClaimReq = useApiRequest();
const processWholeReq = useApiRequest();

// Format date to display only YYYY-MM-DD
function formatDate(dateString) {
  if (!dateString) return 'N/A';
  return dateString.split('T')[0];
}

// ─── Export: Medical Claim Processing Sheet (Excel + PDF, Nyala's sample format) ───

function unwrapList(res) {
  const raw = res?.data ?? res;
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.content)) return raw.content;
  if (Array.isArray(res?.content)) return res.content;
  return [];
}

async function loadClaimsForExport() {
  if (store.claims?.length) return store.claims;
  const res = await getRequestedClaimByBatchDetail({ limit: 1000 }, claimUuid);
  return unwrapList(res);
}

// Policy number and period of insurance come from the institution's contract
let contractCache;
async function loadContract(claims) {
  if (contractCache !== undefined) return contractCache;
  const institutionUuid = claims?.[0]?.institutionUuid;
  if (!institutionUuid) return (contractCache = null);
  try {
    // The endpoint requires a status; the claim's contract may since have expired, so try each in turn
    const wanted = { contractUuid: route.query.contractUuid, policyNumber: route.query.policyNumber };
    contractCache = null;
    for (const status of ['ACTIVE', 'EXPIRED', 'RENEWED', 'PENDING']) {
      try {
        const res = await getInstitutionContracts(institutionUuid, { status, page: 1, limit: 100 });
        const found = pickContract(unwrapList(res), claims, wanted);
        if (found) {
          contractCache = found;
          break;
        }
      } catch {
        // try the next status
      }
    }
  } catch {
    contractCache = null;
  }
  return contractCache;
}

// Ref./Inv. no.: the services' invoice (record) numbers, each once
function invoiceNumbers(claims) {
  const seen = new Map();
  for (const c of claims) {
    for (const part of String(c?.invoiceNumber || c?.recordNumber || '').split(',')) {
      const v = part.trim();
      if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
    }
  }
  return [...seen.values()].join(', ');
}

async function buildSheet() {
  const claims = await loadClaimsForExport();
  if (!claims.length) throw new Error('No claim rows to export');
  const contract = await loadContract(claims);
  const serviceType = String(route.query.serviceType || '').toUpperCase();
  return buildProcessingSheet(claims, {
    institutionName: claims[0]?.institutionName || institutionName.value,
    providerName: claims[0]?.providerName,
    contract,
    claimNo: route.query.claimNumber || claims[0]?.claimNumber || route.query.batchCode || claims[0]?.batchCode || batchCode || '',
    policyNo: route.query.policyNumber || claims[0]?.policyNumber || '',
    refNo: invoiceNumbers(claims),
    expenseType: serviceType === 'CASH' ? 'Cash' : 'Credit',
    claimDate: route.query.claimFromDate || claims[0]?.claimFromDate,
    preparedBy: shortPersonName(authStore.auth?.user),
  });
}

function sheetFileName(sheet) {
  return ['Claim_Processing_Sheet', sheet.claimNo || sheet.providerName || claimUuid]
    .join('_')
    .replace(/[^\w.-]+/g, '_');
}

// ── Processing sheet dialog: fill in rejected bills etc., then print / PDF / Excel ──
const sheetDraft = ref(null);
const sheetOpen = ref(false);
const loadingSheet = ref(false);
const sheetBusy = ref('');
const sheetSummaryNow = computed(() => (sheetDraft.value ? sheetSummary(sheetDraft.value) : null));
const claimantNames = computed(() => {
  const s = sheetDraft.value;
  if (!s) return [];
  return [...new Set(s.accepted.flatMap((x) => [x.claimant, x.employee]).filter((n) => n && n !== '-'))];
});

async function openProcessingSheet() {
  if (loadingSheet.value) return;
  // Re-opening keeps what was typed for this claim
  if (sheetDraft.value) {
    sheetOpen.value = true;
    return;
  }
  loadingSheet.value = true;
  try {
    sheetDraft.value = await buildSheet();
    sheetOpen.value = true;
  } catch (e) {
    toasted(false, '', e?.message || 'Could not prepare the processing sheet');
  } finally {
    loadingSheet.value = false;
  }
}

async function resetProcessingSheet() {
  contractCache = undefined;
  sheetDraft.value = null;
  await openProcessingSheet();
}

function addRejectedBill() {
  sheetDraft.value.rejected.push({ name: '', amount: null, reason: '' });
}

function removeRejectedBill(i) {
  sheetDraft.value.rejected.splice(i, 1);
}

function invalidRejectedBill() {
  return sheetDraft.value.rejected.find(
    (x) => (x.name || x.reason || x.amount) && (!String(x.name || '').trim() || !(Number(x.amount) > 0))
  );
}

async function runSheetAction(kind) {
  if (sheetBusy.value || !sheetDraft.value) return;
  if (invalidRejectedBill()) {
    toasted(false, '', 'Each rejected bill needs a claimant name and an amount');
    return;
  }
  sheetBusy.value = kind;
  try {
    const sheet = sheetDraft.value;
    if (kind === 'print') await printProcessingSheet(sheet);
    else if (kind === 'pdf') await exportProcessingSheetPdf(sheet, sheetFileName(sheet));
    else await exportProcessingSheetExcel(sheet, sheetFileName(sheet));
  } catch (e) {
    toasted(false, '', e?.message || 'Could not create the processing sheet');
  } finally {
    sheetBusy.value = '';
  }
}
// show Process Claim button only if there is NO pending serviceClaimStatus in table
const canProcessWholeClaim = computed(() => {
  const rows = store.claims || [];
  if (!rows.length) return false;
  return rows.every((r) => (r?.serviceClaimStatus || '').toUpperCase() !== 'PROCESSED');
});

// open modal to process entire claim (approve processedBy/{claimUuid})
function openProcessWholeClaim() {
  openModal('CompleteClaim', { 
    title: 'Check Claim', 
    batchCode,
    claimUuid: String(claimUuid),
    onSuccess: () => {
      toasted(true, 'Claim CHECKED successfully');
      router.push('/verify_claims');
      pagination.send();
    }
  });
}

// open settle payment modal with selected services
function openSettlePayment() {
  if (!checked.value.length) {
    toasted(false, 'Please select at least one service to settle');
    return;
  }

  // Gather the full service objects for the selected UUIDs
  const selectedServices = (store.claims || []).filter(c =>
    checked.value.includes(c.serviceProvidedUuid)
  );

  // Get institution info from first claim
  const firstClaim = store.claims?.[0];

  openModal('SettlePayment', {
    title: 'Settle Payment',
    claimUuid: String(claimUuid),
    selectedServices,
    institutionUuid: firstClaim?.institutionUuid || '',
    institutionName: firstClaim?.institutionName || institutionName.value || '',
    onSuccess: () => {
      toasted(true, 'Payment settled successfully');
      
      // Update local state immediately for fast feedback
      const updatedClaims = (store.claims || []).map((claim) => {
        if (checked.value.includes(claim.serviceProvidedUuid)) {
          return { ...claim, serviceClaimStatus: 'PAYED' };
        }
        return claim;
      });
      store.set ? store.set(updatedClaims) : (store.claims = updatedClaims);
      
      checked.value = [];
    }
  });
}

// modal state
const showItemsModal = ref(false);
const modalRow = ref(null);
const modalItems = ref([]);
const modalTitle = ref('Provided Items');

// Computed to determine if the modal should be view-only
const isViewOnly = computed(() => {
  if (!modalRow.value) return false;
  const status = (modalRow.value?.serviceClaimStatus || '').toUpperCase();
  return status === 'PROCESSED' || status === 'CHECKED' || status === 'REJECTED' || status === 'COMPLETED';
});

function openItemsModal(row) {
  modalRow.value = row;
  modalItems.value = row?.providedItemResponses || [];
  modalTitle.value = `Provided Items — ${row?.insuredName || row?.institutionName || ''}`;
  showItemsModal.value = true;
}

function getInitials(name) {
  if (!name || name === 'N/A') return 'I';
  return name.charAt(0).toUpperCase();
}

// Handle checkbox selection
function handleCheckboxChange(selected) {
  checked.value = selected.map(item => item.serviceProvidedUuid);
}

// Watcher to ensure 'PAYED' items are not selectable
watch(checked, (newVal) => {
  const payedUuids = (store.claims || [])
    .filter(c => c.serviceClaimStatus === 'PAYED' || c.serviceClaimStatus === 'PAID')
    .map(c => c.serviceProvidedUuid);
  
  const filtered = newVal.filter(id => !payedUuids.includes(id));
  if (filtered.length !== newVal.length) {
    checked.value = filtered;
  }
});

// Calculate totals for display
const totals = computed(() => {
  const rows = store.claims || [];
  
  // Sum ALL claims in the batch for totalAmount
  const totalAmount = rows.reduce((sum, row) => sum + (row.amount || 0), 0);
  
  const totalItems = rows.reduce((sum, row) => {
    const items = row.providedItemResponses || [];
    return sum + items.reduce((itemSum, item) => itemSum + (item.quantity || 0), 0);
  }, 0);
  
  const processedCount = rows.filter(r => r.serviceClaimStatus === 'PROCESSED').length;
  const pendingCount = rows.filter(r => r.serviceClaimStatus === 'PENDING').length;
  const checkedCount = rows.filter(r => r.serviceClaimStatus === 'CHECKED').length;
  const rejectedCount = rows.filter(r => r.serviceClaimStatus === 'REJECTED').length;
  const completedCount = rows.filter(r => r.serviceClaimStatus === 'COMPLETED').length;
  
  return {
    totalAmount,
    totalItems,
    processedCount,
    pendingCount,
    checkedCount,
    rejectedCount,
    completedCount,
    totalCount: rows.length
  };
});

// Log for debugging
</script>

<template>
  <DefaultPage>
    <!-- Header with Institution Name -->
    <template #header>
      <div class="flex items-center justify-between w-full">
        <div class="flex items-center gap-4">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-full bg-gradient-to-br from-primary to-primary flex items-center justify-center text-white font-bold shadow-lg">
              {{ getInitials(institutionName) }}
            </div>
            <div>
              <h1 class="text-xl font-bold text-ink">{{ institutionName }}</h1>
              <p class="text-sm text-ink-subtle">Completed Claim Details</p>
            </div>
          </div>
          <div class="flex items-center gap-2 px-3 py-1.5 bg-surface-muted rounded-lg border border-line">
            <span class="text-xs font-medium text-ink-muted">Batch:</span>
            <span class="text-xs font-mono text-ink">{{ batchCode || 'N/A' }}</span>
          </div>
          <div class="flex items-center gap-2 px-3 py-1.5 bg-success-soft rounded-lg border border-success/20">
            <span class="text-xs font-medium text-success">Status:</span>
            <span class="text-xs font-semibold text-success-strong">COMPLETED</span>
          </div>
        </div>
      </div>
    </template>

    <template #more>
      <div class="flex gap-3 items-center ml-auto">
        <!-- Medical Claim Processing Sheet: fill in rejected bills, then print / PDF / Excel -->
        <Button
          @click="openProcessingSheet"
          :pending="loadingSheet"
          type="elevated"
          size="sm"
          class="flex gap-2 items-center text-white bg-gradient-to-r from-error to-error hover:from-error hover:to-error-strong shadow-rose-200"
        >
          <div v-html="icons.documentPdf" class="w-4 h-4"></div>
          Processing Sheet
        </Button>
        <Button
          @click="openSettlePayment"
          type="elevated"
          size="sm"
          v-if="checked.length"
          class="flex gap-2 items-center text-white bg-gradient-to-r from-teal-500 to-teal-600 hover:from-teal-600 hover:to-teal-700 shadow-teal-200"
        >
          <div v-html="icons.currencyDollar" class="w-4 h-4"></div>
          Settle Payment ({{ checked.length }})
        </Button>
      </div>
    </template>

    <!-- Summary Cards with Modern Design -->
    <div class="grid grid-cols-1 gap-4 mb-6 md:grid-cols-2 lg:grid-cols-4">
      <div class="p-4 bg-gradient-to-br from-white to-surface-muted rounded-xl border border-line shadow-sm transition-all duration-200 hover:shadow-md">
        <div class="flex items-center">
          <div class="p-3 bg-gradient-to-br from-primary/5 to-primary/10 rounded-xl border border-primary/20">
            <div v-html="icons.documentText" class="w-6 h-6 text-primary"></div>
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-ink-muted">Total Claims</p>
            <div class="flex items-baseline">
              <p class="text-2xl font-bold text-ink">{{ totals.totalCount }}</p>
              <span class="px-2 py-0.5 ml-2 text-xs font-medium text-primary-hover bg-primary/10 rounded-full">
                {{ Math.round((totals.totalCount / totals.totalCount) * 100) || 0 }}%
              </span>
            </div>
          </div>
        </div>
      </div>
      
      <div class="p-4 bg-gradient-to-br from-white to-surface-muted rounded-xl border border-line shadow-sm transition-all duration-200 hover:shadow-md">
        <div class="flex items-center">
          <div class="p-3 bg-gradient-to-br from-success-soft to-success-soft rounded-xl border border-success/20">
            <div v-html="icons.currencyDollar" class="w-6 h-6 text-success"></div>
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-ink-muted">Total Amount</p>
            <div class="flex items-baseline">
              <p class="text-2xl font-bold text-ink">ETB {{ formatCurrency(totals.totalAmount) }}</p>
            </div>
            <p class="mt-1 text-xs text-ink-subtle">
              Across all {{ totals.totalCount }} claims
            </p>
          </div>
        </div>
      </div>
      
      <div class="p-4 bg-gradient-to-br from-white to-surface-muted rounded-xl border border-line shadow-sm transition-all duration-200 hover:shadow-md">
        <div class="flex items-center">
          <div class="p-3 bg-gradient-to-br from-warning-soft to-warning-soft rounded-xl border border-warning/20">
            <div v-html="icons.shoppingBag" class="w-6 h-6 text-warning"></div>
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-ink-muted">Total Items</p>
            <div class="flex items-baseline">
              <p class="text-2xl font-bold text-ink">{{ totals.totalItems }}</p>
              <span class="px-2 py-0.5 ml-2 text-xs font-medium text-warning-strong bg-warning-soft rounded-full">
                {{ Math.round((totals.totalItems / totals.totalCount) || 0) }}/claim
              </span>
            </div>
          </div>
        </div>
      </div>
      
      <div class="p-4 bg-gradient-to-br from-white to-surface-muted rounded-xl border border-line shadow-sm transition-all duration-200 hover:shadow-md">
        <div class="flex items-center">
          <div class="p-3 bg-gradient-to-br from-purple-50 to-purple-100 rounded-xl border border-purple-200">
            <div v-html="icons.chartBar" class="w-6 h-6 text-purple-600"></div>
          </div>
          <div class="ml-4">
            <p class="text-sm font-medium text-ink-muted">Status Overview</p>
            <div class="flex items-center mt-1 space-x-3">
              <span class="inline-flex items-center px-2 py-1 text-xs font-medium text-primary-hover bg-primary/10 rounded-full">
                <div v-html="icons.clock" class="mr-1 w-3 h-3"></div>
                {{ totals.pendingCount }}
              </span>
              <span class="inline-flex items-center px-2 py-1 text-xs font-medium text-success-strong bg-success-soft rounded-full">
                <div v-html="icons.checkCircle" class="mr-1 w-3 h-3"></div>
                {{ totals.processedCount }}
              </span>
              <span class="inline-flex items-center px-2 py-1 text-xs font-medium text-success-strong bg-success-soft rounded-full">
                <div v-html="icons.shieldCheck" class="mr-1 w-3 h-3"></div>
                {{ totals.checkedCount }}
              </span>
              <span class="inline-flex items-center px-2 py-1 text-xs font-medium text-error-strong bg-error-soft rounded-full">
                <div v-html="icons.xCircle" class="mr-1 w-3 h-3"></div>
                {{ totals.rejectedCount }}
              </span>
              <span class="inline-flex items-center px-2 py-1 text-xs font-medium text-primary-hover bg-primary/10 rounded-full">
                <div v-html="icons.checkCircle" class="mr-1 w-3 h-3"></div>
                {{ totals.completedCount }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Selection Info Banner -->
    <div v-if="checked.length" class="p-4 mb-4 bg-gradient-to-r from-primary/5 to-primary/10 rounded-xl border border-primary/20">
      <div class="flex justify-between items-center">
        <div class="flex items-center">
          <div v-html="icons.informationCircle" class="mr-3 w-5 h-5 text-primary"></div>
          <div>
            <p class="text-sm font-semibold text-primary-hover">
              {{ checked.length }} claim{{ checked.length > 1 ? 's' : '' }} selected
            </p>
            <p class="text-sm text-primary-hover">
              Click "Settle Payment" to settle the selected claims
            </p>
          </div>
        </div>
        <Button
          @click="checked = []"
          type="text"
          size="sm"
          class="text-primary-hover hover:text-primary-hover"
        >
          <div v-html="icons.xCircle" class="w-4 h-4"></div>
          Clear Selection
        </Button>
      </div>
    </div>

    <!-- Main Table Area -->
    <div class="overflow-hidden bg-white rounded-xl border border-line shadow-sm">
      <TableWithCheckBox
        :pending="pagination.pending.value"
        :show-pagination="false"
        v-model="checked"
        to-be-selected="serviceProvidedUuid"
        :headers="{
          head: ['Institution', 'Insured Name', 'Items', 'Amount', 'Provided Date', 'Status', 'Actions'],
          row: [ 'institutionName', 'insuredName', 'itemsCount', 'amount', 'providedDate', 'serviceClaimStatus']
        }"
        :rows="store.claims"
        :rowCom="ClaimDetailTableRow"
        :rowComProps="{ selectable: true }"
        placeholder="No claims found in this batch"
      />
      
      <!-- Empty State -->
      <div v-if="!store.claims?.length && !pagination.pending.value" class="p-12 text-center">
        <div class="inline-flex p-4 mb-4 bg-gradient-to-br from-surface-muted to-surface-muted rounded-2xl border border-line">
          <div v-html="icons.documentSearch" class="w-12 h-12 text-ink-subtle"></div>
        </div>
        <h3 class="mb-2 text-lg font-semibold text-ink">No Claims Found</h3>
        <p class="mx-auto max-w-md text-ink-muted">
          There are no claims available for this batch. Please check if the batch code is correct or if claims have been submitted.
        </p>
      </div>
    </div>



    <CheckProvidedItemsMdl
      v-if="showItemsModal"
      :row="modalRow"
      :items="modalItems"
      :title="modalTitle"
      :isServiceClaimRejected="modalRow?.serviceClaimStatus === 'REJECTED'"
      :isServiceClaimCompleted="modalRow?.serviceClaimStatus === 'CHECKED' || modalRow?.serviceClaimStatus === 'PROCESSED' || modalRow?.serviceClaimStatus === 'COMPLETED'"
      @close="showItemsModal = false"
    />
    <Teleport to="body">
      <div
        v-if="sheetOpen && sheetDraft"
        class="flex fixed inset-0 z-[60] justify-center items-start p-4 overflow-y-auto bg-black/40"
        @click.self="sheetOpen = false"
      >
        <div class="my-6 w-full max-w-4xl bg-white rounded-xl shadow-2xl">
          <div class="flex justify-between items-center px-6 py-4 border-b border-line">
            <div>
              <h2 class="text-lg font-semibold text-ink">Medical Claim Processing Sheet</h2>
              <p class="text-xs text-ink-muted">Check the details, add any rejected bills, then print or download.</p>
            </div>
            <button class="p-1.5 rounded-lg text-ink-muted hover:bg-surface-muted" title="Close" @click="sheetOpen = false">✕</button>
          </div>

          <div class="px-6 py-5 space-y-6">
            <!-- Header details -->
            <section class="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Insured company</span>
                <input v-model="sheetDraft.institutionName" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Period of insurance</span>
                <input v-model="sheetDraft.period" placeholder="01/01/2026 - 31/12/2026" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Service provider</span>
                <input v-model="sheetDraft.providerName" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Month</span>
                <input v-model="sheetDraft.month" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Policy no.</span>
                <input v-model="sheetDraft.policyNo" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Claim no.</span>
                <input v-model="sheetDraft.claimNo" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Ref./Inv. no.</span>
                <input v-model="sheetDraft.refNo" placeholder="e.g. DKT/694/26" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Prepared by</span>
                <input v-model="sheetDraft.preparedBy" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
              <label class="block">
                <span class="text-xs font-semibold text-ink-muted">Checked by</span>
                <input v-model="sheetDraft.checkedBy" class="px-2 py-1.5 mt-1 w-full rounded border border-line-strong" />
              </label>
            </section>

            <!-- Accepted bills -->
            <section>
              <h3 class="mb-2 text-sm font-semibold text-ink">Claims ({{ sheetDraft.accepted.length }})</h3>
              <div class="overflow-x-auto rounded-lg border border-line">
                <table class="w-full text-sm">
                  <thead class="bg-surface-muted text-ink-muted">
                    <tr>
                      <th class="px-3 py-2 text-left">Name of Employee</th>
                      <th class="px-3 py-2 text-left">Name of Claimant</th>
                      <th class="px-3 py-2 text-right">Amount</th>
                      <th class="px-3 py-2 text-right">Net Amt</th>
                      <th class="px-3 py-2 text-left">Remark</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(x, i) in sheetDraft.accepted" :key="i" class="border-t border-line">
                      <td class="px-3 py-1.5">{{ x.employee }}</td>
                      <td class="px-3 py-1.5">{{ x.claimant }}</td>
                      <td class="px-3 py-1.5">
                        <input v-model.number="x.amount" type="number" min="0" step="0.01" class="px-2 py-1 w-28 text-right rounded border border-line-strong" />
                      </td>
                      <td class="px-3 py-1.5">
                        <input v-model.number="x.net" type="number" min="0" step="0.01" class="px-2 py-1 w-28 text-right rounded border border-line-strong" />
                      </td>
                      <td class="px-3 py-1.5">
                        <input v-model="x.remark" class="px-2 py-1 w-28 rounded border border-line-strong" />
                      </td>
                    </tr>
                  </tbody>
                  <tfoot class="font-semibold border-t border-line-strong">
                    <tr>
                      <td colspan="2" class="px-3 py-2 text-center">TOTAL</td>
                      <td class="px-3 py-2 text-right">{{ money(sheetSummaryNow.totals.amount) }}</td>
                      <td class="px-3 py-2 text-right">{{ money(sheetSummaryNow.totals.net) }}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <!-- Rejected bills -->
            <section>
              <div class="flex justify-between items-center mb-2">
                <h3 class="text-sm font-semibold text-ink">Rejected bills</h3>
                <Button type="secondary" size="sm" @click="addRejectedBill">+ Add rejected bill</Button>
              </div>
              <datalist id="processing-sheet-claimants">
                <option v-for="n in claimantNames" :key="n" :value="n" />
              </datalist>
              <div class="overflow-x-auto rounded-lg border border-line">
                <table class="w-full text-sm">
                  <thead class="bg-surface-muted text-ink-muted">
                    <tr>
                      <th class="px-3 py-2 text-left">Name of Claimant</th>
                      <th class="px-3 py-2 text-right">Amount</th>
                      <th class="px-3 py-2 text-left">Reason</th>
                      <th class="w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="!sheetDraft.rejected.length">
                      <td colspan="4" class="px-3 py-3 text-center text-ink-subtle">No rejected bills. Use “Add rejected bill” if there are any.</td>
                    </tr>
                    <tr v-for="(x, i) in sheetDraft.rejected" :key="i" class="border-t border-line">
                      <td class="px-3 py-1.5">
                        <input v-model="x.name" list="processing-sheet-claimants" placeholder="Claimant name" class="px-2 py-1 w-full rounded border border-line-strong" />
                      </td>
                      <td class="px-3 py-1.5">
                        <input v-model.number="x.amount" type="number" min="0" step="0.01" placeholder="0.00" class="px-2 py-1 w-28 text-right rounded border border-line-strong" />
                      </td>
                      <td class="px-3 py-1.5">
                        <input v-model="x.reason" placeholder="e.g. Not Insured" class="px-2 py-1 w-full rounded border border-line-strong" />
                      </td>
                      <td class="px-2 py-1.5 text-center">
                        <button class="p-1 rounded text-error hover:bg-error-soft" title="Remove" @click="removeRejectedBill(i)">✕</button>
                      </td>
                    </tr>
                  </tbody>
                  <tfoot class="font-semibold border-t border-line-strong">
                    <tr>
                      <td class="px-3 py-2">Total</td>
                      <td class="px-3 py-2 text-right">{{ money(sheetSummaryNow.totals.rejected) }}</td>
                      <td colspan="2"></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <p class="text-sm text-ink-muted">
              Amount requested (claims + rejected bills):
              <span class="font-semibold text-ink">Birr {{ money(sheetSummaryNow.totals.amount + sheetSummaryNow.totals.rejected) }}</span>
            </p>
          </div>

          <div class="flex flex-wrap gap-2 justify-between items-center px-6 py-4 border-t border-line">
            <button class="text-xs underline text-ink-muted hover:text-ink" @click="resetProcessingSheet">Reset from the claim</button>
            <div class="flex flex-wrap gap-2">
              <Button type="secondary" size="sm" :pending="sheetBusy === 'excel'" @click="runSheetAction('excel')">Download Excel</Button>
              <Button type="secondary" size="sm" :pending="sheetBusy === 'pdf'" @click="runSheetAction('pdf')">Download PDF</Button>
              <Button type="primary" size="sm" :pending="sheetBusy === 'print'" @click="runSheetAction('print')">Print</Button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </DefaultPage>
</template>

<style scoped>
/* Smooth transitions */
* {
  transition-property: background-color, border-color, color, fill, stroke, opacity, box-shadow, transform;
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
  transition-duration: 200ms;
}

/* Custom scrollbar for better UX */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: rgb(var(--surface-muted));
  border-radius: 4px;
}

::-webkit-scrollbar-thumb {
  background: rgb(var(--line-strong));
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: rgb(var(--ink-subtle));
}

/* Gradient text for special elements */
.gradient-text {
  background: linear-gradient(135deg, rgb(var(--primary)) 0%, rgb(var(--primary-hover)) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
</style>