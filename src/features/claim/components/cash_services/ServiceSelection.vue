<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import Button from "@/components/Button.vue";
import ModalFormSubmitButton from "@/components/new_form_builder/ModalFormSubmitButton.vue";
import CustomSelect from "@/components/CustomSelect.vue";
import Table from "@/components/Table.vue";
import datePicker from "@/components/datePicker.vue";
import { usePagination } from "@/composables/usePagination";
import icons from "@/utils/icons";
import { getAlreadyMappedActiveProviders } from "@/features/providers/api/providerApi";
import {
  getPackageDropdown,
  getEligiblePackage,
} from "@/features/product_settings/api/coverageApi";
import { createCashServiceProvided, updateServiceProvided } from "@/features/claim/api/claimApi";
import { formatCurrency, toasted } from "@/utils/utils";
import { getAllDrugs } from "@/features/provider_contracts/service/api/drugApi";

const emit = defineEmits(["submitted"]);
interface Props {
  institutionUuid?: string;
  payerInstitutionContractUuid?: string;
  insuredUuid?: string;
  dependantUuid?: string | null;
  person?: any;
  cashPeriodLimitPerDay?: any;
  editServiceProvided?: any;
  contractBeginDate?: string;
  contractEndDate?: string;
}
const props = defineProps<Props>();

type EligibleService = {
  eligibleServiceUuid: string;
  serviceId: string;
  itemCode: string;
  item: string;
  price: number;
};

type ServiceItem = {
  serviceId: string;
  itemUuid?: string;
  serviceName: string;
  serviceCode: string;
  qty: number;
  unitPrice: number;
  totalPrice: number;
  recordNumber: string;
  packageUuid: string;
  eligibleServiceUuid?: string;
  itemType: "SERVICE" | "DRUG";
  deleted?: boolean;
  c_section?: boolean;
};

const provider = ref("");
const providerContractUuid = ref("");
const pkg = ref("");
const otherProviderName = ref("");
const isOtherProvider = ref(false);

const activeItemTab = ref<"SERVICE" | "DRUG">("SERVICE");

const dispensingDate = ref("");
const referenceNumber = ref("");
const isSubmittingAdd = ref(false);
const isSubmittingGenerate = ref(false);
const isSubmittingAny = computed(() => isSubmittingAdd.value || isSubmittingGenerate.value);

function parseCashPeriodLimitDays(input: any): number {
  if (input === null || input === undefined || input === "") return 90;
  if (typeof input === "number" && Number.isFinite(input)) return input > 0 ? Math.floor(input) : 90;
  const raw = String(input).trim();
  const m = raw.match(/\d+/);
  const n = m ? Number(m[0]) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 90;
  return Math.floor(n);
}

function toISODate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const cashLimitDays = computed(() => parseCashPeriodLimitDays(props.cashPeriodLimitPerDay));

const maxDispensingDate = computed(() => {
  const todayStr = toISODate(new Date());
  if (props.contractEndDate) {
    const endStr = props.contractEndDate.slice(0, 10);
    return endStr < todayStr ? endStr : todayStr;
  }
  return todayStr;
});

const minDispensingDate = computed(() => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - cashLimitDays.value);
  const limitDateStr = toISODate(d);
  if (props.contractBeginDate) {
    const beginStr = props.contractBeginDate.slice(0, 10);
    return beginStr > limitDateStr ? beginStr : limitDateStr;
  }
  return limitDateStr;
});

const isDispensingDateOutOfRange = computed(() => {
  if (!dispensingDate.value) return false;
  return dispensingDate.value < minDispensingDate.value || dispensingDate.value > maxDispensingDate.value;
});

const submitted = ref(false);

const missingRequiredFields = computed(() => {
  const missing: string[] = [];
  if (!provider.value) missing.push("Provider");
  if (provider.value === "OTHER" && !otherProviderName.value) missing.push("Provider Name");
  if (!pkg.value) missing.push("Package");
  if (!dispensingDate.value) missing.push("Dispensing Date");
  if (!referenceNumber.value) missing.push("Reference Number");
  if (!items.value.length) missing.push("At least one item");
  return missing;
});

const files = ref([] as File[]);

// Manual service entry for "Other" provider
const manualServiceCode = ref("");
const manualServiceName = ref("");
const manualServicePrice = ref<number | null>(null);
const manualServiceQty = ref(1);

const manualDrugCode = ref("");
const manualDrugName = ref("");
const manualDrugPrice = ref<number | null>(null);
const manualDrugQty = ref(1);

function onFilesSelected(ev: Event) {
  const input = ev.target as HTMLInputElement;
  const newFiles = Array.from(input?.files ?? []) as File[];
  // Add new files to existing files (don't replace)
  const combined = [...files.value, ...newFiles];
  files.value = combined.slice(0, 20); // arbitrary cap
  // Reset input so same file can be selected again
  input.value = "";
}

function removeFile(index: number) {
  files.value.splice(index, 1);
}

// Providers mapped to the single policy
const providersReq = usePagination({
  auto: false,
  cb: (data: any) =>
    getAlreadyMappedActiveProviders(props.payerInstitutionContractUuid, data),
});

watch(
  () => props.payerInstitutionContractUuid,
  (v) => {
    if (!v) return;
    providersReq.send();
  },
  { immediate: true }
);

// Update providerContractUuid when provider changes
watch([() => providersReq.data.value, provider], () => {
  if (provider.value === "OTHER") {
    isOtherProvider.value = true;
    providerContractUuid.value = "";
    if (!isEditMode.value) {
      otherProviderName.value = "";
    }
    activeItemTab.value = "SERVICE";
    // Reset manual service fields
    manualServiceCode.value = "";
    manualServiceName.value = "";
    manualServicePrice.value = null;
    manualServiceQty.value = 1;
    manualDrugCode.value = "";
    manualDrugName.value = "";
    manualDrugPrice.value = null;
    manualDrugQty.value = 1;
  } else {
    isOtherProvider.value = false;
    const list: any[] = (providersReq.data.value as any[]) || [];
    const selected = list.find((x: any) => x.providerUuid === provider.value);
    providerContractUuid.value = selected?.payerProviderContractUuid || "";
    otherProviderName.value = "";
  }
});

// Packages available for insured
const packagesReq = usePagination({
  auto: false,
  cb: () => getPackageDropdown(props.insuredUuid, props.dependantUuid),
});

watch(
  () => props.insuredUuid,
  (v) => {
    if (!v) return;
    packagesReq.send();
  },
  { immediate: true }
);

// Eligible services of selected package & provider contract
const eligibleReq = usePagination({
  auto: false,
  cb: () =>
    getEligiblePackage(pkg.value, providerContractUuid.value).then(
      (r) => (r as any)?.data?.packageEligibleServices || []
    ),
});

watch([pkg, providerContractUuid], () => {
  if (pkg.value && providerContractUuid.value) eligibleReq.send();
});

// Cart & Search
const qty = ref(1);
const searchCode = ref("");
const searchName = ref("");
const selectedPrice = ref<number | null>(null);
const items = ref<ServiceItem[]>([]);

const editingIndex = ref<number | null>(null);
const editingItemType = ref<"SERVICE" | "DRUG" | null>(null);
const editingIsEligible = ref(false);

const isDependent = computed(() => !!props.dependantUuid);

const isEditMode = computed(() => Boolean(props.editServiceProvided));

function restoreItem(i: number) {
  const current = items.value[i];
  if (!current) return;
  items.value[i] = { ...current, deleted: false };
}

function hydrateFromEditPayload(payload: any) {
  if (!payload) return;

  const contractUuidFromApi = payload?.contractUuid || payload?.payerInstitutionContractUuid || '';
  const providerUuidFromApi = payload?.providerUuid || '';
  const providerNameFromApi = payload?.providerName || '';
  const providedDateFromApi = payload?.providedDate ? String(payload.providedDate).slice(0, 10) : '';
  const recordNumberFromApi = payload?.recordNumber || payload?.serviceProvidedUuid || '';

  dispensingDate.value = providedDateFromApi || dispensingDate.value;
  referenceNumber.value = recordNumberFromApi || referenceNumber.value;

  const providersList: any[] = (providersReq.data.value as any[]) || [];
  const foundProvider = providersList.find((x: any) => x?.providerUuid === providerUuidFromApi);
  // If backend didn't send providerUuid, this is an OTHER provider by definition
  if (!providerUuidFromApi) {
    provider.value = 'OTHER';
    otherProviderName.value = providerNameFromApi || '';
  } else if (foundProvider?.providerUuid) {
    provider.value = foundProvider.providerUuid;
    otherProviderName.value = '';
  } else {
    // providerUuid exists but not in dropdown list -> treat as OTHER
    provider.value = 'OTHER';
    otherProviderName.value = providerNameFromApi || '';
  }

  providerContractUuid.value = contractUuidFromApi;

  const providedItems = Array.isArray(payload?.providedItemResponses)
    ? payload.providedItemResponses
    : [];

  items.value = providedItems.map((it: any) => ({
    serviceId: it?.itemId || '',
    itemUuid: it?.providedItemUuid || '',
    serviceName: it?.itemName || '',
    serviceCode: it?.itemCode || '',
    qty: Number(it?.quantity) || 1,
    unitPrice: Number(it?.unitPrice) || 0,
    totalPrice: Number(it?.totalPrice) || 0,
    recordNumber: recordNumberFromApi,
    packageUuid: it?.packageUuid || '',
    eligibleServiceUuid: undefined,
    itemType: String(it?.itemType || 'SERVICE').toUpperCase() === 'DRUG' ? 'DRUG' : 'SERVICE',
    deleted: false,
    c_section: false,
  }));

  // Pick a package if possible (use first item's package)
  if (!pkg.value) {
    const firstPkg = items.value.find((x) => x?.packageUuid)?.packageUuid;
    if (firstPkg) pkg.value = firstPkg;
  }
}

watch(
  () => props.editServiceProvided,
  (v) => {
    if (!v) return;
    hydrateFromEditPayload(v);
  },
  { immediate: true }
);

const selectedPackageRow = computed<any | null>(() => {
  const list: any[] = (packagesReq.data.value as any[]) || [];
  if (!pkg.value) return null;
  return list.find((p: any) => p?.packageUuid === pkg.value) || null;
});

function getPackageLimit(p: any): number {
  if (!p) return 0;
  // Individual_Plan: the dependant's own row, its amounts are the main ones (dep* are for shared plans)
  if (isDependent.value && p.planType !== 'Individual_Plan') {
    const depLimit = Number(p.depSumAssured ?? 0);
    if (Number.isFinite(depLimit) && depLimit > 0) return depLimit;
  }
  const limit = Number(p.sumAssured ?? 0);
  return Number.isFinite(limit) ? limit : 0;
}

function getPackageUsed(p: any): number {
  if (!p) return 0;
  // Individual_Plan: the dependant's own row, its amounts are the main ones (dep* are for shared plans)
  if (isDependent.value && p.planType !== 'Individual_Plan') {
    const depUsed = Number(p.depUsedBenefit ?? 0);
    if (Number.isFinite(depUsed) && depUsed > 0) return depUsed;
  }
  const used = Number(p.used ?? 0);
  return Number.isFinite(used) ? used : 0;
}

function getCartTotalForPackage(packageUuid: string, excludeIndex: number | null = null): number {
  return items.value.reduce((sum, it, idx) => {
    if (excludeIndex !== null && idx === excludeIndex) return sum;
    if (it.packageUuid !== packageUuid) return sum;
    return sum + Number(it.totalPrice || 0);
  }, 0);
}

function getRemainingForPackage(packageUuid: string, excludeIndex: number | null = null): number {
  const list = (packagesReq.data.value as any[]) || [];
  const p = list.find((x: any) => x?.packageUuid === packageUuid);
  if (!p) return 0;
  
  const limit = getPackageLimit(p);
  const used = getPackageUsed(p);
  const cart = getCartTotalForPackage(packageUuid, excludeIndex);
  const ownRemaining = limit - used - cart;

  // Check cup relation
  let cupUuid = p.cupPackageUuid || null;
  if (!cupUuid) {
    const isCupPackage = list.some((x: any) => x?.cupPackageUuid === p.packageUuid);
    if (isCupPackage) {
      cupUuid = p.packageUuid;
    }
  }

  if (cupUuid) {
    const cupPkg = list.find((x: any) => x?.packageUuid === cupUuid);
    if (cupPkg) {
      const cupLimit = getPackageLimit(cupPkg);
      const cuppedPkgs = list.filter(
        (x: any) => x?.cupPackageUuid === cupUuid || x?.packageUuid === cupUuid
      );
      
      const totalUsedInCup = cuppedPkgs.reduce((sum, x) => sum + getPackageUsed(x), 0);
      const totalCartInCup = cuppedPkgs.reduce(
        (sum, x) => sum + getCartTotalForPackage(x.packageUuid, excludeIndex),
        0
      );
      const cupRemaining = cupLimit - totalUsedInCup - totalCartInCup;
      return Math.min(ownRemaining, cupRemaining);
    }
  }

  return ownRemaining;
}

const selectedPackageBalance = computed(() => {
  const p = selectedPackageRow.value;
  if (!p) {
    return {
      limit: 0,
      used: 0,
      cart: 0,
      remaining: 0,
    };
  }
  const limit = getPackageLimit(p);
  const used = getPackageUsed(p);
  const cart = getCartTotalForPackage(p.packageUuid);
  const remaining = getRemainingForPackage(p.packageUuid);
  return { limit, used, cart, remaining };
});

// Dropdown state management
const showCodeDropdown = ref(false);
const showNameDropdown = ref(false);
const isProgrammaticUpdate = ref(false);
const hasValidSelection = ref(false);
const lastSelectedCode = ref("");
const lastSelectedName = ref("");

const filteredServices = computed<EligibleService[]>(() => {
  let rows = (eligibleReq.data.value || []) as any[] as EligibleService[];

  // Remove already selected services (but not the one being edited, so Update can find it)
  const selectedServiceIds = items.value
    .filter((_, i) => i !== editingIndex.value)
    .map((item) => item.serviceId);
  rows = rows.filter((r) => !selectedServiceIds.includes(r.serviceId));

  // Filter by code if provided
  if (searchCode.value) {
    rows = rows.filter((r: EligibleService) =>
      (r.itemCode || "").toLowerCase().includes(searchCode.value.toLowerCase())
    );
  }

  // Filter by name if provided
  if (searchName.value) {
    rows = rows.filter((r: EligibleService) =>
      (r.item || "").toLowerCase().includes(searchName.value.toLowerCase())
    );
  }

  return rows;
});

// Dropdown handlers
function handleCodeFocus() {
  if (!isProgrammaticUpdate.value && filteredServices.value.length > 0) {
    showCodeDropdown.value = true;
  }
}

function handleNameFocus() {
  if (!isProgrammaticUpdate.value && filteredServices.value.length > 0) {
    showNameDropdown.value = true;
  }
}

function handleCodeBlur() {
  nextTick(() => {
    showCodeDropdown.value = false;
  });
}

function handleNameBlur() {
  nextTick(() => {
    showNameDropdown.value = false;
  });
}

function selectFromDropdown(item: EligibleService, source = "name") {
  isProgrammaticUpdate.value = true;

  searchCode.value = item.itemCode;
  searchName.value = item.item;
  selectedPrice.value = item.price;

  lastSelectedCode.value = item.itemCode;
  lastSelectedName.value = item.item;
  hasValidSelection.value = true;

  showCodeDropdown.value = false;
  showNameDropdown.value = false;

  nextTick(() => {
    setTimeout(() => {
      isProgrammaticUpdate.value = false;
    }, 400);
  });
}

function addService() {
  if (!pkg.value) {
    toasted(false, "", "Please select a package");
    return;
  }
  if (!searchName.value || !searchCode.value || selectedPrice.value === null) {
    toasted(false, "", "Please select a service");
    return;
  }

  // Find the selected service to get its ID
  const selectedService = filteredServices.value.find(
    (s) => s.itemCode === searchCode.value && s.item === searchName.value
  );

  if (!selectedService) {
    toasted(false, "", "Service not found");
    return;
  }

  const q = Math.max(1, Math.floor(Number(qty.value) || 1));
  const unitPrice = Number(selectedPrice.value) || 0;
  const totalPrice = unitPrice * q;

  const row: ServiceItem = {
    serviceId: selectedService.serviceId as string,
    serviceName: selectedService.item as string,
    serviceCode: selectedService.itemCode as string,
    qty: q,
    unitPrice,
    totalPrice,
    recordNumber: referenceNumber.value || "",
    packageUuid: pkg.value,
    eligibleServiceUuid: selectedService.eligibleServiceUuid,
    itemType: "SERVICE",
  };

  if (editingIndex.value !== null) {
    items.value[editingIndex.value] = row;
    editingIndex.value = null;
    editingItemType.value = null;
    editingIsEligible.value = false;
    toasted(true,"Item updated");
  } else {
    items.value.push(row);
    toasted(true,"Service added successfully");
  }

  resetSearchForm();
}

function resetSearchForm() {
  searchCode.value = "";
  searchName.value = "";
  selectedPrice.value = null;
  qty.value = 1;
  hasValidSelection.value = false;
  lastSelectedCode.value = "";
  lastSelectedName.value = "";
  showCodeDropdown.value = false;
  showNameDropdown.value = false;
}

function addManualService() {
  if (!pkg.value) {
    toasted(false, "", "Please select a package");
    return;
  }

  if (!otherProviderName.value) {
    toasted(false, "", "Please enter provider name");
    return;
  }

  if (!manualServiceName.value || manualServicePrice.value === null || manualServiceQty.value <= 0) {
    toasted(false, "", "Please fill all manual service fields");
    return;
  }

  const unitPrice = Number(manualServicePrice.value) || 0;
  const totalPrice = unitPrice * (Number(manualServiceQty.value) || 1);

  const row: ServiceItem = {
    // serviceId: `manual-${Date.now()}`,
    serviceName: manualServiceName.value,
    serviceCode: manualServiceCode.value || "",
    qty: Number(manualServiceQty.value),
    unitPrice,
    totalPrice,
    recordNumber: referenceNumber.value || "",
    packageUuid: pkg.value,
    eligibleServiceUuid: undefined,
    itemType: "SERVICE",
  };

  if (editingIndex.value !== null) {
    items.value[editingIndex.value] = row;
    editingIndex.value = null;
    editingItemType.value = null;
    editingIsEligible.value = false;
    toasted(true,"Item updated");
  } else {
    items.value.push(row);
    toasted(true,"Manual service added");
  }

  // Reset manual service form
  manualServiceCode.value = "";
  manualServiceName.value = "";
  manualServicePrice.value = null;
  manualServiceQty.value = 1;
  // toasted(true, "Manual service added successfully");
}

function addManualDrug() {
  if (!pkg.value) {
    toasted(false, "", "Please select a package");
    return;
  }

  if (isOtherProvider.value && !otherProviderName.value) {
    toasted(false, "", "Please enter provider name");
    return;
  }

  if (!manualDrugName.value || manualDrugPrice.value === null || manualDrugQty.value <= 0) {
    toasted(false, "", "Please fill all drug fields");
    return;
  }

  const unitPrice = Number(manualDrugPrice.value) || 0;
  const qtyVal = Number(manualDrugQty.value) || 1;
  const totalPrice = unitPrice * qtyVal;

  // An edited drug keeps its id (and any saved-item fields) so it isn't saved as a new item
  const existing = editingIndex.value !== null ? items.value[editingIndex.value] : null;
  const row: ServiceItem = {
    ...(existing || {}),
    serviceId: existing?.serviceId || `drug-${Date.now()}`,
    serviceName: manualDrugName.value,
    serviceCode: manualDrugCode.value || "",
    qty: qtyVal,
    unitPrice,
    totalPrice,
    recordNumber: referenceNumber.value || "",
    packageUuid: pkg.value,
    eligibleServiceUuid: undefined,
    itemType: "DRUG",
  };

  if (editingIndex.value !== null) {
    items.value[editingIndex.value] = row;
    editingIndex.value = null;
    editingItemType.value = null;
    editingIsEligible.value = false;
    toasted(true,"Item updated");
  } else {
    items.value.push(row);
    toasted(true,"Drug added");
  }

  manualDrugCode.value = "";
  manualDrugName.value = "";
  manualDrugPrice.value = null;
  manualDrugQty.value = 1;
}

// ── Drug search: the selected provider's priced drug list (system providers only) ──
const drugResults = ref<any[]>([]);
const drugSearching = ref(false);
const showDrugDropdown = ref(false);
let drugSearchTimer: ReturnType<typeof setTimeout> | undefined;
let drugSearchSeq = 0;
let drugJustPicked = false;
const canSearchDrugs = computed(() => !!provider.value && provider.value !== "OTHER" && !isOtherProvider.value);

watch(manualDrugName, (q) => {
  if (drugJustPicked) {
    drugJustPicked = false;
    return;
  }
  clearTimeout(drugSearchTimer);
  const term = String(q || "").trim();
  if (!canSearchDrugs.value || term.length < 2) {
    drugResults.value = [];
    showDrugDropdown.value = false;
    return;
  }
  drugSearchTimer = setTimeout(async () => {
    const seq = ++drugSearchSeq;
    drugSearching.value = true;
    try {
      const res: any = await getAllDrugs(provider.value, { searchKey: term, page: 1, limit: 20 });
      if (seq !== drugSearchSeq) return; // a newer search is running
      const raw = res?.data ?? res;
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.content) ? raw.content : [];
      drugResults.value = list.slice(0, 20);
      showDrugDropdown.value = list.length > 0;
    } catch {
      if (seq === drugSearchSeq) drugResults.value = [];
    } finally {
      if (seq === drugSearchSeq) drugSearching.value = false;
    }
  }, 300);
});

function pickDrug(d: any) {
  drugJustPicked = true;
  manualDrugName.value = d?.drugName || d?.name || "";
  manualDrugCode.value = d?.drugCode || d?.code || "";
  const price = Number(d?.price ?? d?.unitPrice);
  if (Number.isFinite(price) && price > 0) manualDrugPrice.value = price; // still editable afterwards
  showDrugDropdown.value = false;
}

function hideDrugDropdownSoon() {
  setTimeout(() => (showDrugDropdown.value = false), 150);
}

function removeItem(i: number) {
  if (isEditMode.value) {
    const current = items.value[i];
    if (!current) return;
    items.value[i] = { ...current, deleted: true };
    return;
  }
  items.value.splice(i, 1);
}

function editItem(i: number) {
  const current = items.value[i];
  if (!current) return;

  editingIndex.value = i;
  editingItemType.value = current.itemType;
  pkg.value = current.packageUuid;

  if (current.itemType === "DRUG") {
    activeItemTab.value = "DRUG";
    // Load into manual drug entry
    manualDrugCode.value = current.serviceCode || "";
    manualDrugName.value = current.serviceName || "";
    manualDrugPrice.value = Number(current.unitPrice) || 0;
    manualDrugQty.value = Number(current.qty) || 1;
    editingIsEligible.value = false;
    return;
  }

  // SERVICE
  activeItemTab.value = "SERVICE";
  const isEligible = !!current.eligibleServiceUuid;
  editingIsEligible.value = isEligible;
  if (isEligible) {
    // Load into eligible service picker
    searchCode.value = current.serviceCode || "";
    searchName.value = current.serviceName || "";
    selectedPrice.value = Number(current.unitPrice) || 0;
    qty.value = Number(current.qty) || 1;
  } else {
    // Load into manual service entry
    manualServiceCode.value = current.serviceCode || "";
    manualServiceName.value = current.serviceName || "";
    manualServicePrice.value = Number(current.unitPrice) || 0;
    manualServiceQty.value = Number(current.qty) || 1;
  }
}

function findItemIndex(row: any): number {
  const byRef = items.value.indexOf(row as any);
  if (byRef !== -1) return byRef;
  const serviceId = row?.serviceId;
  const packageUuid = row?.packageUuid;
  const itemType = row?.itemType;
  const serviceCode = row?.serviceCode;
  const serviceName = row?.serviceName;
  return items.value.findIndex(
    (it) =>
      (serviceId ? it.serviceId === serviceId : true) &&
      it.packageUuid === packageUuid &&
      it.itemType === itemType &&
      it.serviceCode === serviceCode &&
      it.serviceName === serviceName
  );
}

function editItemByRow(row: any) {
  const idx = findItemIndex(row);
  if (idx === -1) return;
  editItem(idx);
}

function removeItemByRow(row: any) {
  const idx = findItemIndex(row);
  if (idx === -1) return;
  removeItem(idx);
}

function restoreItemByRow(row: any) {
  const idx = findItemIndex(row);
  if (idx === -1) return;
  restoreItem(idx);
}

const grandTotal = computed<number>(() =>
  items.value.reduce((s, it) => {
    if (it?.deleted) return s;
    return s + Number(it.totalPrice || 0);
  }, 0)
);

const itemsWithCoverage = computed(() => {
  const list = items.value || [];
  const pkgs: any[] = (packagesReq.data.value as any[]) || [];
  const remainingMap = new Map<string, number>();
  const cupRemainingMap = new Map<string, number>();

  return list.map((it) => {
    const key = it.packageUuid;
    const p = pkgs.find((x: any) => x?.packageUuid === key);

    if (!remainingMap.has(key)) {
      const start = getPackageLimit(p) - getPackageUsed(p);
      remainingMap.set(key, start);
    }

    let cupUuid: string | null = null;
    if (p) {
      cupUuid = p.cupPackageUuid || null;
      if (!cupUuid) {
        const isCupPackage = pkgs.some((x: any) => x?.cupPackageUuid === p.packageUuid);
        if (isCupPackage) {
          cupUuid = p.packageUuid;
        }
      }
    }

    if (cupUuid && !cupRemainingMap.has(cupUuid)) {
      const cupPkg = pkgs.find((x: any) => x?.packageUuid === cupUuid);
      const cupLimit = getPackageLimit(cupPkg);
      const cuppedPkgs = pkgs.filter(
        (x: any) => x?.cupPackageUuid === cupUuid || x?.packageUuid === cupUuid
      );
      const totalUsedInCup = cuppedPkgs.reduce((sum, x) => sum + getPackageUsed(x), 0);
      cupRemainingMap.set(cupUuid, cupLimit - totalUsedInCup);
    }

    const beforeOwn = remainingMap.get(key) || 0;
    const afterOwn = beforeOwn - Number(it.totalPrice || 0);
    remainingMap.set(key, afterOwn);

    let afterCup = afterOwn;
    if (cupUuid) {
      const beforeCup = cupRemainingMap.get(cupUuid) || 0;
      afterCup = beforeCup - Number(it.totalPrice || 0);
      cupRemainingMap.set(cupUuid, afterCup);
    }

    const after = cupUuid ? Math.min(afterOwn, afterCup) : afterOwn;

    return {
      ...it,
      remainingAfter: after,
      overBy: after < 0 ? Math.abs(after) : 0,
      isOverLimit: after < 0,
    };
  });
});

const providerOptions = computed(() => {
  const systemProviders = ((providersReq.data.value as any[]) || []).map((p: any) => ({
    value: p.providerUuid as string,
    label: p.providerName as string,
  }));
  // "Other" first, then the system providers
  return [{ value: "OTHER", label: "🔹 Other Provider" }, ...systemProviders];
});
const packageOptions = computed(() =>
  ((packagesReq.data.value as any[]) || []).map((p: any) => ({
    value: p.packageUuid as string,
    label: p.packageName as string,
  }))
);

const cellsSpec = {
  price: (v: number) => formatCurrency(v as any),
};

async function submit(action: "add" | "generate" = "add") {
  submitted.value = true;
  if (missingRequiredFields.value.length) {
    toasted(false, "", `Missing required: ${missingRequiredFields.value.join(", ")}`);
    return;
  }

  if (isDispensingDateOutOfRange.value) {
    toasted(
      false,
      "",
      `Dispensing Date must be between ${minDispensingDate.value} and ${maxDispensingDate.value}`
    );
    return;
  }

  const contractUuidToSubmit = isOtherProvider.value
    ? (props.payerInstitutionContractUuid as any)
    : (providerContractUuid.value as any);

  if (!contractUuidToSubmit) {
    toasted(false, "", "Missing contract information");
    return;
  }

  if (action === 'generate') {
    isSubmittingGenerate.value = true;
  } else {
    isSubmittingAdd.value = true;
  }
  try {
    const form = new FormData();
    const providersList: any[] = (providersReq.data.value as any[]) || [];
    const selectedProvider = providersList.find((x: any) => x.providerUuid === provider.value);
    const providerNameToSubmit = isOtherProvider.value
      ? otherProviderName.value
      : (selectedProvider?.providerName || "");

    if (!props.insuredUuid) {
      toasted(false, "", "Missing insured information");
      return;
    }

    if (!providerNameToSubmit) {
      toasted(false, "", "Missing provider name");
      return;
    }

    const body = {
      contractUuid: contractUuidToSubmit,
      providerName: providerNameToSubmit,
      totalPrice: grandTotal.value,
      providedDate: dispensingDate.value,
      insuredUuid: props.insuredUuid,
      dependentUuid: props.dependantUuid || undefined,
      deleted: false,
      items: items.value.map((item) => ({
        serviceId: item.serviceId,
        itemUuid: item.itemUuid || undefined,
        serviceName: item.serviceName,
        serviceCode: item.serviceCode,
        qty: item.qty,
        totalPrice: item.totalPrice,
        recordNumber: referenceNumber.value,
        packageUuid: item.packageUuid,
        itemType: item.itemType,
        c_section: Boolean(item.c_section),
        deleted: Boolean(item.deleted),
      })),
    };

    files.value.forEach((f) => form.append("attachment", f));

    const res = isEditMode.value
      ? await updateServiceProvided(props.editServiceProvided?.serviceProvidedUuid || props.editServiceProvided?.id || '', (() => {
          const updateForm = new FormData();
          // attachments
          files.value.forEach((f) => updateForm.append('attachment', f));
          // backend expects itemRequests field
          updateForm.append('itemRequests', JSON.stringify(body));
          return updateForm;
        })())
      : await createCashServiceProvided((() => {
          // Backend expects raw JSON string in multipart field name exactly as shown by swagger
          form.append("serviceProvidedRequest ", JSON.stringify(body));
          return form;
        })());
    if (res?.success) {
      toasted(true,"Cash service submitted");
      items.value = [];
      files.value = [];
      submitted.value = false;

      emit("submitted", action);
    } else {
      toasted(false, "Failed to submit service");
    }
  } catch (error) {
    console.error('❌ Submit error:', error);
    toasted(false, "Error submitting service");
  } finally {
    isSubmittingAdd.value = false;
    isSubmittingGenerate.value = false;
  }
}
</script>

<template>
  <div class="mx-auto space-y-6 w-full max-w-2xl xl:max-w-4xl 2xl:max-w-[80rem] ">
    <!-- Provider, Package, Date & Reference (Same Line) -->
    <div class="p-4 bg-white rounded-lg border border-line shadow-sm">
      <div
        :class="[
          'grid grid-cols-1 gap-4',
          isOtherProvider ? 'md:grid-cols-5' : 'md:grid-cols-4',
        ]"
      >
        <div>
          <label class="block mb-2 text-sm font-semibold text-ink-muted">🏥 Provider<span class="text-error">*</span></label>
          <CustomSelect
            v-model="provider"
            placeholder="Choose provider..."
            :options="providerOptions"
            class="w-full"
          />
          <p v-if="submitted && !provider" class="mt-1 text-xs text-error">Provider is required.</p>
        </div>
        <div v-if="isOtherProvider">
          <label class="block mb-2 text-sm font-semibold text-ink-muted">🏢 Provider Name<span class="text-error">*</span></label>
          <input
            v-model="otherProviderName"
            placeholder="Enter provider name..."
            class="pl-2 w-full h-10 text-sm bg-white rounded-md border border-line-strong transition-all focus:ring-2 focus:ring-primary focus:border-primary"
          />
          <p v-if="submitted && isOtherProvider && !otherProviderName" class="mt-1 text-xs text-error">Provider name is required.</p>
        </div>
        <div>
          <label class="block mb-2 text-sm font-semibold text-ink-muted">📦 Package<span class="text-error">*</span></label>
          <CustomSelect
            v-model="pkg"
            placeholder="Choose package..."
            :options="packageOptions"
            :disabled="!provider"
            class="w-full"
          />
          <div v-if="pkg && selectedPackageRow" class="mt-1 text-xs text-ink-muted">
            <div class="flex gap-3 items-center">
              <span class="font-semibold text-ink-muted">Limit:</span>
              <span>{{ formatCurrency(selectedPackageBalance.limit) }}</span>
              <span class="font-semibold text-ink-muted">Used:</span>
              <span>{{ formatCurrency(selectedPackageBalance.used) }}</span>
              <span class="font-semibold text-ink-muted">Cart:</span>
              <span>{{ formatCurrency(selectedPackageBalance.cart) }}</span>
            </div>
            <div class="mt-0.5">
              <span class="font-semibold text-ink-muted">Remaining:</span>
              <span :class="selectedPackageBalance.remaining < 0 ? 'text-error-strong font-bold' : 'text-success-strong font-bold'">
                {{ formatCurrency(selectedPackageBalance.remaining) }}
              </span>
              <span v-if="selectedPackageBalance.remaining < 0" class="ml-2 font-semibold text-error-strong">
                (Over limit by {{ formatCurrency(Math.abs(selectedPackageBalance.remaining)) }})
              </span>
              <span v-if="isDependent" class="ml-2 text-ink-subtle">(Dependent)</span>
            </div>
          </div>
          <p v-if="submitted && !pkg" class="mt-1 text-xs text-error">Package is required.</p>
        </div>
        <div>
          <label class="block mb-2 text-sm font-semibold text-ink-muted">📅 Dispensing Date<span class="text-error">*</span></label>
          <datePicker
            label=""
            required
            v-model="dispensingDate"
            :min="minDispensingDate"
            :max="maxDispensingDate"
            :error="submitted && (!dispensingDate || isDispensingDateOutOfRange)"
            :errorMessage="
              submitted && isDispensingDateOutOfRange
                ? `Dispensing date must be between ${minDispensingDate} and ${maxDispensingDate}`
                : ''
            "
          />
          <p v-if="submitted && !dispensingDate" class="mt-1 text-xs text-error">Dispensing date is required.</p>
          <p v-else-if="submitted && isDispensingDateOutOfRange" class="mt-1 text-xs text-error">
            Dispensing date must be between {{ minDispensingDate }} and {{ maxDispensingDate }}.
          </p>
        </div>
        <div>
          <label class="block mb-2 text-sm font-semibold text-ink-muted">🔢 Reference Number<span class="text-error">*</span></label>
          <input
            v-model="referenceNumber"
            placeholder="e.g., CR-002"
            class="pl-2 w-full h-10 text-sm bg-white rounded-md border border-line-strong transition-all focus:ring-2 focus:ring-primary focus:border-primary"
          />
          <p v-if="submitted && !referenceNumber" class="mt-1 text-xs text-error">Reference number is required.</p>
        </div>
      </div>
    </div>

    <!-- Manual Service Entry (for "Other" Provider) -->
    <div class="p-4 bg-white rounded-lg border border-line shadow-sm">
      <div class="flex gap-2 items-center mb-4">
        <button
          type="button"
          @click="activeItemTab = 'SERVICE'"
          :class="[
            'px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors',
            activeItemTab === 'SERVICE'
              ? 'bg-primary text-white border-primary'
              : 'bg-white text-ink-muted border-line-strong hover:bg-surface-muted'
          ]"
        >
          Service
        </button>
        <button
          type="button"
          @click="activeItemTab = 'DRUG'"
          :class="[
            'px-3 py-1.5 text-xs font-semibold rounded-md border transition-colors',
            activeItemTab === 'DRUG'
              ? 'bg-error text-white border-error'
              : 'bg-white text-ink-muted border-line-strong hover:bg-surface-muted'
          ]"
        >
          Drug
        </button>
      </div>

      <div v-if="activeItemTab === 'SERVICE'">
        <!-- Manual Service Entry (for "Other" Provider) -->
        <div v-if="isOtherProvider" class="p-4 bg-primary/5 rounded-lg border border-primary/20 shadow-sm">
          <h3 class="mb-4 text-sm font-bold text-primary-hover">📝 Manual Service Entry</h3>
          <div class="grid grid-cols-1 gap-4 items-end sm:grid-cols-2 lg:grid-cols-9">
        <!-- Service Code (2 cols) -->
        <div class="lg:col-span-2">
          <label class="block mb-2 text-xs font-semibold text-ink-muted">Code (optional)</label>
          <input
            v-model="manualServiceCode"
            placeholder="e.g., SRV001"
            class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary"
          />
        </div>

        <!-- Service Name (3 cols) -->
        <div class="lg:col-span-3">
          <label class="block mb-2 text-xs font-semibold text-ink-muted">Service Name</label>
          <input
            v-model="manualServiceName"
            placeholder="e.g., Consultation"
            class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary"
          />
        </div>

        <!-- Price (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted">Price</label>
          <input
            v-model.number="manualServicePrice"
            type="number"
            placeholder="0.00"
            min="0"
            step="0.01"
            class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary"
          />
        </div>

        <!-- Qty (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted">Qty</label>
          <input
            v-model.number="manualServiceQty"
            type="number"
            placeholder="1"
            min="1"
            class="py-2 pl-2 w-full text-sm text-center bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary"
          />
        </div>

        <!-- Total (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted">Total</label>
          <input
            :value="
              manualServicePrice && manualServiceQty
                ? formatCurrency(manualServicePrice * manualServiceQty)
                : '0.00'
            "
            readonly
            class="py-2 pl-2 w-full text-sm font-bold text-primary-hover bg-primary/10 rounded border border-primary/30 cursor-not-allowed"
          />
        </div>

        <!-- Add Button (1 col) -->
        <div class="lg:col-span-1">
          <button
            @click="addManualService"
            :disabled="!pkg || !manualServiceName || !manualServicePrice || !manualServiceQty"
            class="py-2 pl-2 w-full text-sm font-bold text-white bg-primary rounded hover:bg-primary-hover disabled:bg-line-strong disabled:cursor-not-allowed"
          >
            {{ editingIndex !== null && editingItemType === 'SERVICE' && !editingIsEligible ? '✏️ Update' : '➕ Add' }}
          </button>
        </div>
          </div>
        </div>

        <!-- Service Selection (9-Column Grid Layout) -->
        <div v-else class="p-4 bg-success-soft rounded-lg border border-line shadow-sm">
          <div class="grid grid-cols-1 gap-4 items-end sm:grid-cols-2 lg:grid-cols-9">
        <!-- Service Code (2 cols) -->
        <div class="relative lg:col-span-2">
          <label class="block mb-2 text-xs font-semibold text-ink-muted"
            >Code</label
          >
          <input
            v-model="searchCode"
            placeholder="Search code..."
            @focus="handleCodeFocus"
            @blur="handleCodeBlur"
            :disabled="!pkg"
            class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all px- focus:ring-2 focus:ring-primary disabled:bg-surface-muted disabled:cursor-not-allowed"
          />
          <!-- Code Dropdown -->
          <div
            v-if="showCodeDropdown && filteredServices.length > 0"
            class="overflow-auto absolute z-50 mt-1 w-full max-h-48 bg-white rounded border border-line shadow-lg"
          >
            <div
              v-for="item in filteredServices"
              :key="item.eligibleServiceUuid"
              class="px-2 py-1.5 text-xs text-ink-muted border-b border-line cursor-pointer hover:bg-primary/5 last:border-b-0"
              @mousedown.prevent="selectFromDropdown(item, 'code')"
            >
              <div class="font-semibold text-ink">{{ item.itemCode }}</div>
              <div class="text-xs text-ink-subtle">{{ item.item }}</div>
            </div>
          </div>
        </div>

        <!-- Service Name (3 cols) -->
        <div class="relative lg:col-span-3">
          <label class="block mb-2 text-xs font-semibold text-ink-muted"
            >Service Name</label
          >
          <input
            v-model="searchName"
            placeholder="Search name..."
            @focus="handleNameFocus"
            @blur="handleNameBlur"
            :disabled="!pkg"
            class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary disabled:bg-surface-muted disabled:cursor-not-allowed"
          />
          <!-- Name Dropdown -->
          <div
            v-if="showNameDropdown && filteredServices.length > 0"
            class="overflow-auto absolute z-50 mt-1 w-full max-h-48 bg-white rounded border border-line shadow-lg"
          >
            <div
              v-for="item in filteredServices"
              :key="item.eligibleServiceUuid"
              class="px-2 py-1.5 text-xs text-ink-muted border-b border-line cursor-pointer hover:bg-primary/5 last:border-b-0"
              @mousedown.prevent="selectFromDropdown(item, 'name')"
            >
              <div class="font-semibold text-ink">{{ item.item }}</div>
              <div class="text-xs text-ink-subtle">{{ item.itemCode }}</div>
            </div>
          </div>
        </div>

        <!-- Price (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted"
            >Price</label
          >
          <!-- Filled from the contract price; can be changed to what was actually charged -->
          <input
            v-model.number="selectedPrice"
            type="number"
            min="0"
            step="0.01"
            placeholder="0.00"
            :disabled="!searchCode && !searchName"
            title="Contract price — edit if the provider charged a different amount"
            class="py-2 pl-2 w-full text-sm font-semibold text-ink bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary focus:border-primary disabled:bg-surface-muted disabled:cursor-not-allowed"
          />
        </div>

        <!-- Qty (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted"
            >Qty</label
          >
          <input
            v-model.number="qty"
            type="number"
            min="1"
            class="py-2 pl-2 w-full text-sm text-center bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-primary"
          />
        </div>

        <!-- Total (1 col) -->
        <div class="lg:col-span-1">
          <label class="block mb-2 text-xs font-semibold text-ink-muted"
            >Total</label
          >
          <input
            :value="
              selectedPrice && qty
                ? formatCurrency(selectedPrice * qty)
                : '0.00'
            "
            readonly
            class="py-2 pl-2 w-full text-sm font-bold text-primary-hover bg-primary/5 rounded border border-primary/30 cursor-not-allowed"
          />
        </div>

        <!-- Add Button (1 col) -->
        <div class="lg:col-span-1">
          <button
            @click="addService"
            :disabled="!searchCode || !searchName || !selectedPrice"
            class="py-2 pl-2 w-full text-sm font-bold text-white bg-primary rounded hover:bg-primary-hover disabled:bg-line-strong disabled:cursor-not-allowed"
          >
            {{ editingIndex !== null && editingItemType === 'SERVICE' && editingIsEligible ? '✏️ Update' : '➕ Add' }}
          </button>
        </div>
          </div>
        </div>
      </div>

      <div v-else class="p-4 bg-warning-soft rounded-lg border border-error/20 shadow-sm">
        <h3 class="mb-4 text-sm font-bold text-error-strong">💊 Manual Drug Entry</h3>
        <div class="grid grid-cols-1 gap-4 items-end sm:grid-cols-2 lg:grid-cols-9">
          <div class="lg:col-span-2">
            <label class="block mb-2 text-xs font-semibold text-ink-muted">Code (optional)</label>
            <input
              v-model="manualDrugCode"
              placeholder="e.g., DR001"
              class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-error"
            />
          </div>

          <div class="relative lg:col-span-3">
            <label class="block mb-2 text-xs font-semibold text-ink-muted">
              Drug Name
              <span v-if="canSearchDrugs" class="font-normal text-ink-subtle">(type to search the provider's drug list)</span>
            </label>
            <input
              v-model="manualDrugName"
              :placeholder="canSearchDrugs ? 'Search or type a drug, e.g. Amoxicillin' : 'e.g., Amoxicillin'"
              autocomplete="off"
              @focus="showDrugDropdown = drugResults.length > 0"
              @blur="hideDrugDropdownSoon"
              @keydown.esc="showDrugDropdown = false"
              class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-error"
            />
            <span v-if="drugSearching" class="absolute right-2 bottom-2.5 text-[11px] text-ink-subtle">Searching…</span>
            <ul
              v-if="showDrugDropdown"
              class="overflow-y-auto absolute z-30 mt-1 w-full max-h-60 bg-white rounded-lg border shadow-lg border-line"
            >
              <li
                v-for="d in drugResults"
                :key="d.drugUuid || d.drugCode || d.drugName"
                @mousedown.prevent="pickDrug(d)"
                class="flex gap-3 justify-between items-center px-3 py-2 text-sm cursor-pointer hover:bg-error-soft"
              >
                <span class="min-w-0 truncate">
                  <span class="font-medium text-ink">{{ d.drugName || d.name }}</span>
                  <span v-if="d.drugCode" class="ml-1 text-xs text-ink-subtle">{{ d.drugCode }}</span>
                </span>
                <span v-if="d.price != null" class="text-xs font-semibold whitespace-nowrap text-ink-muted">{{ formatCurrency(d.price) }}</span>
              </li>
            </ul>
          </div>

          <div class="lg:col-span-1">
            <label class="block mb-2 text-xs font-semibold text-ink-muted">Price</label>
            <input
              v-model.number="manualDrugPrice"
              type="number"
              placeholder="0.00"
              min="0"
              step="0.01"
              class="py-2 pl-2 w-full text-sm bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-error"
            />
          </div>

          <div class="lg:col-span-1">
            <label class="block mb-2 text-xs font-semibold text-ink-muted">Qty</label>
            <input
              v-model.number="manualDrugQty"
              type="number"
              placeholder="1"
              min="1"
              class="py-2 pl-2 w-full text-sm text-center bg-white rounded border border-line-strong transition-all focus:ring-2 focus:ring-error"
            />
          </div>

          <div class="lg:col-span-1">
            <label class="block mb-2 text-xs font-semibold text-ink-muted">Total</label>
            <input
              :value="
                manualDrugPrice && manualDrugQty
                  ? formatCurrency(manualDrugPrice * manualDrugQty)
                  : '0.00'
              "
              readonly
              class="py-2 pl-2 w-full text-sm font-bold text-error-strong bg-error-soft rounded border border-error/40 cursor-not-allowed"
            />
          </div>

          <div class="lg:col-span-1">
            <button
              @click="addManualDrug"
              :disabled="!pkg || !manualDrugName || !manualDrugPrice || !manualDrugQty"
              class="py-2 pl-2 w-full text-sm font-bold text-white bg-error rounded hover:bg-error-strong disabled:bg-line-strong disabled:cursor-not-allowed"
            >
              {{ editingIndex !== null && editingItemType === 'DRUG' ? '✏️ Update' : '➕ Add' }}
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Cart & Details -->
    <div class="grid grid-cols-1 gap-6">
      <!-- Cart Section - Table Format -->
      <div
        class="overflow-hidden bg-white rounded-xl border border-line shadow-sm"
      >
        <div class="px-6 py-4 bg-surface-muted border-b border-line">
          <h3 class="text-lg font-bold text-ink">📋 Services List</h3>
          <p class="text-sm text-ink-muted">{{ items.length }} item(s)</p>
        </div>
        <div class="p-6">
          <p v-if="submitted && !items.length" class="mb-3 text-xs text-error">Please add at least one item.</p>
          <div v-if="!items.length" class="py-8 text-center">
            <div
              class="inline-flex justify-center items-center mb-4 w-16 h-16 bg-surface-muted rounded-full"
            >
              <svg
                class="w-8 h-8 text-ink-subtle"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="2"
                  d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"
                />
              </svg>
            </div>
            <p class="font-medium text-ink-subtle">Cart is empty</p>
            <p class="mt-1 text-xs text-ink-subtle">Add services from the list</p>
          </div>
          <div v-else class="overflow-x-auto">
            <div class="min-w-[980px]">
              <Table
                :pending="false"
                :headers="{
                  head: ['Type', 'Code', 'Service Name', 'Price', 'Qty', 'Total', 'Balance', 'actions'],
                  row: ['itemType', 'serviceCode', 'serviceName', 'unitPrice', 'qty', 'totalPrice', 'remainingAfter'],
                }"
                :rows="itemsWithCoverage"
                :cells="{
                  unitPrice: (v) => formatCurrency(v),
                  totalPrice: (v) => formatCurrency(v),
                  remainingAfter: (v) => formatCurrency(v),
                }"
              >
                <template #serviceCode="{ row }">
                  <div
                    class="max-w-[140px] truncate"
                    :class="row?.deleted ? 'text-error-strong line-through' : ''"
                    :title="row?.serviceCode || ''"
                  >
                    {{ row?.serviceCode }}
                  </div>
                </template>

                <template #serviceName="{ row }">
                  <div
                    class="max-w-[260px] truncate"
                    :class="row?.deleted ? 'text-error-strong line-through' : ''"
                    :title="row?.serviceName || ''"
                  >
                    {{ row?.serviceName }}
                  </div>
                </template>

                <template #remainingAfter="{ row }">
                  <div class="flex flex-col">
                    <span :class="row?.isOverLimit ? 'text-error-strong font-bold' : 'text-success-strong font-semibold'">
                      {{ formatCurrency(row?.remainingAfter || 0) }}
                    </span>
                    <span v-if="row?.isOverLimit" class="text-[11px] text-error-strong">
                      Over by {{ formatCurrency(row?.overBy || 0) }}
                    </span>
                  </div>
                </template>

                <template #actions="{ row }">
                  <div class="flex gap-2 items-center">
                    <button
                      type="button"
                      @click="editItemByRow(row)"
                      :disabled="row?.deleted"
                      class="inline-flex justify-center items-center w-8 h-8 rounded-lg border transition-colors text-primary bg-primary/5 border-primary/15 hover:bg-primary/10 disabled:opacity-50 disabled:cursor-not-allowed"
                      title="Edit"
                    >
                      <span class="inline-flex w-4 h-4" v-html="icons.edit"></span>
                    </button>
                    <button
                      v-if="!row?.deleted"
                      type="button"
                      @click="removeItemByRow(row)"
                      class="inline-flex justify-center items-center w-8 h-8 rounded-lg border transition-colors text-error bg-error-soft border-error/15 hover:bg-error/10"
                      title="Remove"
                    >
                      <span class="inline-flex w-5 h-5" v-html="icons.delete"></span>
                    </button>
                    <button
                      v-else
                      type="button"
                      @click="restoreItemByRow(row)"
                      class="inline-flex items-center px-2.5 h-8 text-xs font-semibold rounded-lg border transition-colors text-success-strong bg-success-soft border-success/20 hover:bg-success/10"
                      title="Restore"
                    >
                      Restore
                    </button>
                  </div>
                </template>
              </Table>
            </div>
          </div>
          <div v-if="items.length" class="p-3 mt-4 bg-primary/5 rounded-lg border border-primary/20">
            <div class="flex justify-between items-center">
              <span class="font-bold text-ink">Grand Total</span>
              <span class="text-lg font-bold text-primary">{{
                formatCurrency(grandTotal)
              }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- Details Section -->
      <div
        class="overflow-hidden bg-white rounded-xl border border-line shadow-sm"
      >
        <div class="px-6 py-4 bg-surface-muted border-b border-line">
          <h3 class="text-lg font-bold text-ink">📝 Request Details</h3>
        </div>
        <div class="p-6 space-y-4">
          <!-- File Upload -->
          <div>
            <label class="block mb-2 text-sm font-semibold text-ink-muted">📎 Medical Files <span class="text-xs font-normal text-ink-subtle">(optional)</span></label>
            <div
              class="p-4 text-center bg-surface-muted rounded-lg border border-line-strong border-dashed transition-colors cursor-pointer hover:bg-surface-muted"
            >
              <input
                type="file"
                multiple
                accept="image/*,.pdf"
                @change="onFilesSelected"
                class="hidden"
                id="file-input"
              />
              <label for="file-input" class="cursor-pointer">
                <svg
                  class="mx-auto mb-2 w-8 h-8 text-ink-subtle"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    stroke-width="2"
                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                  />
                </svg>
                <p class="text-sm font-medium text-ink-muted">Click to upload</p>
                <p class="mt-1 text-xs text-ink-subtle">
                  Images or PDF (max 20 files)
                </p>
              </label>
            </div>
            <ul v-if="files.length" class="mt-3 space-y-2 text-xs">
              <li
                v-for="(f, i) in files"
                :key="i"
                class="flex gap-2 justify-between items-center p-2 bg-success-soft rounded border border-success/20"
              >
                <div
                  class="flex flex-1 gap-2 items-center min-w-0 text-success-strong"
                >
                  <svg
                    class="flex-shrink-0 w-4 h-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                  <span class="truncate">{{ f.name }}</span>
                </div>
                <button
                  @click="removeFile(i)"
                  type="button"
                  class="flex-shrink-0 font-bold text-error hover:text-error-strong"
                >
                  ✕
                </button>
              </li>
            </ul>
          </div>
        </div>
      </div>
    </div>

    <!-- Submit Button - Bottom of Page -->
    <div v-if="submitted && missingRequiredFields.length" class="p-3 mb-3 bg-error-soft rounded-lg border border-error/20">
      <p class="text-sm font-semibold text-error-strong">Please fill the required fields:</p>
      <ul class="mt-1 ml-5 text-sm list-disc text-error-strong">
        <li v-for="(f, i) in missingRequiredFields" :key="i">{{ f }}</li>
      </ul>
    </div>
    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <ModalFormSubmitButton
        @click="() => submit('add')"
        :pending="isSubmittingAdd"
        btn-text="Submit & Add"
        :disabled="isSubmittingAny"
        class="w-full"
        :class="{
          'opacity-60 cursor-not-allowed': missingRequiredFields.length,
        }"
      />
      <ModalFormSubmitButton
        @click="() => submit('generate')"
        :pending="isSubmittingGenerate"
        btn-text="Submit & Generate"
        :disabled="isSubmittingAny"
        class="w-full"
        :class="{
          'opacity-60 cursor-not-allowed': missingRequiredFields.length,
        }"
      />
    </div>
  </div>
</template>
