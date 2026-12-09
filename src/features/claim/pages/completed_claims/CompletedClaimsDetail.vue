<!-- CompletedClaimsDetail.vue - Updated with institution name handling -->
<script setup>
import DefaultPage from '@/components/DefaultPage.vue';
import { usePagination } from "@/composables/usePagination";
import { getClaimDetail } from '../../api/claimApi';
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

// Claim / policy number: from the list page's link; if the link didn't carry them, ask the claim itself
async function loadClaimHeader() {
  if (route.query.claimNumber) return { claimNumber: route.query.claimNumber, policyNumber: route.query.policyNumber };
  try {
    const res = await getClaimDetail(claimUuid);
    const raw = res?.data ?? res;
    const c = raw?.claim || raw?.claimResponse || (Array.isArray(raw?.content) ? raw.content[0] : raw) || {};
    return { claimNumber: c.claimNumber || '', policyNumber: c.policyNumber || route.query.policyNumber || '' };
  } catch {
    return { claimNumber: '', policyNumber: route.query.policyNumber || '' };
  }
}

async function buildSheet() {
  const claims = await loadClaimsForExport();
  if (!claims.length) throw new Error('No claim rows to export');
  const header = await loadClaimHeader();
  const contract = await loadContract(claims);
  const serviceType = String(route.query.serviceType || '').toUpperCase();
  return buildProcessingSheet(claims, {
    institutionName: claims[0]?.institutionName || institutionName.value,
    providerName: claims[0]?.providerName,
    contract,
    claimNo: header.claimNumber || claims[0]?.claimNumber || route.query.batchCode || claims[0]?.batchCode || batchCode || '',
    policyNo: header.policyNumber || claims[0]?.policyNumber || '',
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
// Rows of the claims table with the employee / claimant cells spanning their rows, as on the sheet
const sheetRows = computed(() => {
  const list = sheetDraft.value?.accepted || [];
  const out = list.map((x) => ({ x, empSpan: 0, claimSpan: 0 }));
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j + 1 < list.length && list[j + 1].employee === list[i].employee) j++;
    out[i].empSpan = j - i + 1;
    for (let k = i; k <= j; ) {
      let m = k;
      while (m + 1 <= j && list[m + 1].claimant === list[k].claimant) m++;
      out[k].claimSpan = m - k + 1;
      k = m + 1;
    }
    i = j + 1;
  }
  return out;
});

// Amount cells show 2,800.00 like the sheet; while a cell is being edited it shows the plain number
const editingCell = ref('');
function cellValue(id, v) {
  if (editingCell.value === id) return v ?? '';
  return v === null || v === undefined || v === '' ? '' : money(v);
}
function setCell(obj, field, raw) {
  const s = String(raw).replace(/,/g, '').trim();
  obj[field] = s === '' ? null : Number(s);
}

const sheetInfoFields = [
  ['institutionName', 'INSURED COMPANY'],
  ['period', 'PERIOD OF INSURANCE'],
  ['providerName', 'SERVICE PROVIDER'],
  ['month', 'MONTH'],
  ['expenseType', 'EXPENSE TYPE'],
  ['branch', 'BRANCH'],
  ['policyNo', 'POLICY NO.'],
  ['claimNo', 'CLAIM NO.'],
  ['refNo', 'REF./INV. NO.'],
];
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
      <Transition name="sheet-fade">
        <div
          v-if="sheetOpen && sheetDraft"
          class="flex fixed inset-0 z-[1000] flex-col bg-ink/60 backdrop-blur-sm"
          @keydown.esc="sheetOpen = false"
        >
          <!-- Toolbar -->
          <div class="flex flex-wrap shrink-0 gap-3 justify-between items-center px-4 py-3 text-white sm:px-6 bg-ink/80">
            <div class="min-w-0">
              <p class="text-sm font-semibold">Medical Claim Processing Sheet</p>
              <p class="text-xs text-white/70">Click any field on the sheet to edit it, then print or download.</p>
            </div>
            <div class="flex flex-wrap gap-2 items-center">
              <button class="px-3 py-1.5 text-xs underline text-white/80 hover:text-white" @click="resetProcessingSheet">Reset</button>
              <button class="sheet-tool" :disabled="!!sheetBusy" @click="runSheetAction('excel')">{{ sheetBusy === 'excel' ? 'Preparing…' : 'Excel' }}</button>
              <button class="sheet-tool" :disabled="!!sheetBusy" @click="runSheetAction('pdf')">{{ sheetBusy === 'pdf' ? 'Preparing…' : 'Download PDF' }}</button>
              <button class="sheet-tool sheet-tool-primary" :disabled="!!sheetBusy" @click="runSheetAction('print')">{{ sheetBusy === 'print' ? 'Preparing…' : 'Print' }}</button>
              <button class="grid place-items-center ml-1 w-8 h-8 rounded-lg text-white/80 hover:bg-white/10 hover:text-white" title="Close" @click="sheetOpen = false">✕</button>
            </div>
          </div>

          <!-- The sheet, laid out like the printed A4 page -->
          <div class="overflow-auto flex-1 px-3 py-6 sm:px-6" @click.self="sheetOpen = false">
            <div class="sheet-paper">
              <p class="sheet-title">NYALA INSURANCE S.CO.</p>
              <p class="sheet-title">LIFE AND HEALTH SERVICE CENTER</p>
              <p class="sheet-title">MEDICAL CLAIM PROCESSING SHEET</p>

              <div class="mt-1">
                <div v-for="[key, label] in sheetInfoFields" :key="key" class="sheet-info-row">
                  <span class="sheet-info-label">{{ label }}</span>
                  <span class="sheet-info-colon">:</span>
                  <input
                    v-model="sheetDraft[key]"
                    class="sheet-edit sheet-info-value"
                    :class="{ 'uppercase': key === 'institutionName', 'sheet-missing': ['policyNo', 'claimNo'].includes(key) && !sheetDraft[key] }"
                    :placeholder="['policyNo', 'claimNo', 'refNo'].includes(key) ? 'type here' : ''"
                  />
                </div>
                <div class="sheet-info-row">
                  <span class="sheet-info-label">AMOUNT REQUESTED</span>
                  <span class="sheet-info-colon">:</span>
                  <span class="sheet-info-value">Birr {{ money(sheetSummaryNow.totals.amount + sheetSummaryNow.totals.rejected) }}</span>
                </div>
              </div>

              <!-- Claims -->
              <table class="mt-5 w-full sheet-table">
                <colgroup>
                  <col style="width: 29%" /><col style="width: 24%" /><col style="width: 17%" /><col style="width: 15%" /><col style="width: 15%" />
                </colgroup>
                <thead>
                  <tr>
                    <th class="text-left">Name of Employee</th>
                    <th class="text-left">Name of Claimant</th>
                    <th>Amount</th>
                    <th>Net Amt</th>
                    <th>Remark</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, i) in sheetRows" :key="i">
                    <td v-if="r.empSpan" :rowspan="r.empSpan" class="align-middle">{{ r.x.employee }}</td>
                    <td v-if="r.claimSpan" :rowspan="r.claimSpan" class="align-middle">{{ r.x.claimant }}</td>
                    <td class="p-0"><input :value="cellValue(`a${i}`, r.x.amount)" inputmode="decimal" @focus="editingCell = `a${i}`" @blur="editingCell = &apos;&apos;" @input="setCell(r.x, &apos;amount&apos;, $event.target.value)" class="text-right sheet-edit sheet-cell" /></td>
                    <td class="p-0"><input :value="cellValue(`n${i}`, r.x.net)" inputmode="decimal" @focus="editingCell = `n${i}`" @blur="editingCell = &apos;&apos;" @input="setCell(r.x, &apos;net&apos;, $event.target.value)" class="text-right sheet-edit sheet-cell" /></td>
                    <td class="p-0"><input v-model="r.x.remark" class="text-center sheet-edit sheet-cell" /></td>
                  </tr>
                  <tr v-if="!sheetRows.length"><td colspan="5">&nbsp;</td></tr>
                </tbody>
                <tfoot>
                  <tr>
                    <td class="font-bold text-center">TOTAL</td>
                    <td></td>
                    <td class="font-bold text-right">{{ money(sheetSummaryNow.totals.amount) }}</td>
                    <td class="font-bold text-right">{{ money(sheetSummaryNow.totals.net) }}</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>

              <!-- Rejected bills -->
              <datalist id="processing-sheet-claimants">
                <option v-for="n in claimantNames" :key="n" :value="n" />
              </datalist>
              <!-- Shown only once a rejected bill is added -->
              <button v-if="!sheetDraft.rejected.length" class="mt-4 sheet-add" @click="addRejectedBill">+ Add rejected bill</button>
              <div v-else class="relative mt-5" style="width: 85%">
                <p class="font-bold text-center" style="margin-left: 29%; width: 24%">Rejected bills</p>
                <table class="w-full sheet-table">
                  <colgroup>
                    <col style="width: 34.1%" /><col style="width: 28.2%" /><col />
                  </colgroup>
                  <thead>
                    <tr>
                      <th class="text-left">Name of Claimant</th>
                      <th>Amount</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(x, i) in sheetDraft.rejected" :key="i" class="group">
                      <td class="p-0"><input v-model="x.name" list="processing-sheet-claimants" placeholder="Claimant name" class="sheet-edit sheet-cell" /></td>
                      <td class="p-0"><input :value="cellValue(`r${i}`, x.amount)" inputmode="decimal" placeholder="0.00" @focus="editingCell = `r${i}`" @blur="editingCell = &apos;&apos;" @input="setCell(x, &apos;amount&apos;, $event.target.value)" class="text-right sheet-edit sheet-cell" /></td>
                      <td class="relative p-0">
                        <input v-model="x.reason" placeholder="Reason" class="pr-7 sheet-edit sheet-cell" />
                        <button
                          class="absolute right-1 top-1/2 px-1 text-sm leading-none -translate-y-1/2 text-error opacity-60 hover:opacity-100"
                          title="Remove this bill"
                          @click="removeRejectedBill(i)"
                        >✕</button>
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <td class="font-bold">Total</td>
                      <td class="font-bold text-right">{{ money(sheetSummaryNow.totals.rejected) }}</td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
                <button class="sheet-add" @click="addRejectedBill">+ Add rejected bill</button>
              </div>

              <!-- Signatures -->
              <div class="grid grid-cols-3 gap-4 mt-8 text-[13px] font-bold">
                <div v-for="[key, label] in [['preparedBy', 'Prepared By'], ['checkedBy', 'Checked By'], ['approvedBy', 'Approved By']]" :key="key">
                  <div class="flex items-baseline">
                    <span class="whitespace-nowrap">{{ label }} :&nbsp;</span>
                    <input v-model="sheetDraft[key]" class="min-w-0 font-bold sheet-edit" placeholder="name" />
                  </div>
                  <p class="mt-1">Signature:____________</p>
                  <p class="mt-1">Date: ____________</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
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
.sheet-fade-enter-active, .sheet-fade-leave-active { transition: opacity 0.15s ease; }
.sheet-fade-enter-from, .sheet-fade-leave-to { opacity: 0; }
/* Processing sheet dialog: looks like the printed A4 page */
.sheet-paper {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
  padding: 48px 56px 64px;
  background: #fff;
  color: #000;
  font-family: "Times New Roman", Times, serif;
  font-size: 14px;
  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.35);
}
.sheet-title { font-weight: 700; text-decoration: underline; line-height: 1.35; }
.sheet-info-row { display: flex; align-items: baseline; line-height: 1.55; font-weight: 700; }
.sheet-info-label { width: 29%; flex-shrink: 0; }
.sheet-info-colon { width: 10px; flex-shrink: 0; }
.sheet-info-value { flex: 1; font-weight: 700; }
.sheet-edit {
  background: transparent;
  border: 1px dashed transparent;
  border-radius: 2px;
  outline: none;
  font: inherit;
  color: inherit;
  padding: 0 3px;
}
.sheet-edit:hover { border-color: #b9b9b9; background: #fffdf0; }
.sheet-edit:focus { border-color: #8a6d3b; border-style: solid; background: #fffbe6; }
.sheet-edit::placeholder { color: #b0b0b0; font-weight: 400; font-style: italic; }
.sheet-edit::-webkit-outer-spin-button, .sheet-edit::-webkit-inner-spin-button { -webkit-appearance: none; margin: 0; }
.sheet-edit[type="number"] { -moz-appearance: textfield; }
.sheet-missing { background: #fff4d6; border-color: #e0b04f; }
.sheet-table { border-collapse: collapse; }
.sheet-table th, .sheet-table td { border: 1px solid #000; padding: 2px 5px; vertical-align: middle; }
.sheet-table th { background: #ddd9c4; font-weight: 700; text-align: center; }
.sheet-table th.text-left { text-align: left; }
.sheet-table td.p-0 { padding: 0; }
.sheet-cell { display: block; width: 100%; padding: 2px 5px; }
.sheet-add {
  margin-top: 6px;
  font-family: ui-sans-serif, system-ui, sans-serif;
  font-size: 12px;
  font-weight: 600;
  color: #b42318;
  border: 1px dashed #e4a19a;
  border-radius: 6px;
  padding: 3px 10px;
  background: #fff5f4;
}
.sheet-add:hover { background: #ffe9e6; }
.sheet-tool {
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 600;
  border-radius: 8px;
  border: 1px solid rgba(255, 255, 255, 0.35);
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
.sheet-tool:hover { background: rgba(255, 255, 255, 0.18); }
.sheet-tool:disabled { opacity: 0.6; cursor: wait; }
.sheet-tool-primary { background: #fff; color: #111; border-color: #fff; }
.sheet-tool-primary:hover { background: #f0f0f0; }
@media (max-width: 640px) { .sheet-paper { padding: 24px 16px 32px; font-size: 12px; } }</style>