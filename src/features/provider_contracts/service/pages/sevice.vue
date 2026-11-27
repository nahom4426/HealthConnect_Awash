<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from "vue";
import { useRoute } from "vue-router";
import icons from "@/utils/icons";
import { toasted } from "@/utils/utils";
import Drugs from "../components/Drugs.vue";
import ServiceList from "../components/ServiceList.vue";
import Button from "@/components/Button.vue";
import { openModal } from "@customizer/modal-x";
import ChangeRequestList from "../../change_requests/components/ChangeRequestList.vue";
import { useChangeRequestAlerts } from "@/stores/changeRequestAlerts";

const route = useRoute();
const items = ["Services", "Drugs"];

const components = [
  {
    name: "Services",
    component: ServiceList,
  },
  {
    name: "Change Requests",
    key: "change-requests",
    component: ChangeRequestList,
  },
  // {
  //   name: "Drugs",
  //   component: Drugs,
  // },
];

// ?tab=change-requests opens that tab (the change request page links back here).
const initialTab = components.findIndex((c) => c.key && c.key === route.query.tab);
const active = ref(initialTab > 0 ? initialTab : 0);
const onServicesTab = computed(() => components[active.value].name === "Services");

const setActive = (item) => {
  active.value = item;
};

// Badge on the Change Requests tab: this contract's requests still waiting for review (shared count, also
// used by the menu and the contract lists).
const changeRequestAlerts = useChangeRequestAlerts();
const pendingRequests = computed(() => changeRequestAlerts.countFor(route.params.id));
onMounted(() => changeRequestAlerts.refresh());
// A request may have been finalized since the page opened (detail page, another browser tab).
watch(active, () => changeRequestAlerts.refresh());

const tabProps = computed(() =>
  onServicesTab.value ? { search: search.value, refetch: refetchServices.value } : {},
);

// Get provider ID from route
const providerId = computed(() =>  route.params.providerUuid);
const payerProviderContractUuid = computed(() =>  route.params.id);
const providerName = computed(() => {
  const raw = route.params.providerName;
  return raw ? decodeURIComponent(raw) : 'Provider Services';
});
const search = ref("");
const refetchServices = ref(0);

const openImportServices = () => {
  openModal('Import', {
    type: 'service',
    onRefetch: () => {
      refetchServices.value += 1;
    },
  });
};

const handleServiceImported = (e) => {
  refetchServices.value += 1;
};

onMounted(() => {
  window.addEventListener('service-imported', handleServiceImported);
});

onUnmounted(() => {
  window.removeEventListener('service-imported', handleServiceImported);
});

const openAssignToPackages = () => {
  if (!payerProviderContractUuid.value) {
    toasted(false, "", "Provider ID not found in route");
    return;
  }

  openModal('SelectCoverageForServiceAssignment', {
    payerProviderContractUuid: payerProviderContractUuid.value,
    providerName: providerName.value,
  });
};

</script>
<template>
  <div class="flex flex-col gap-6 p-6 bg-white rounded-lg">
    <div class="flex justify-between items-center">
      <div class="flex justify-between items-center mb-4">
  <!-- Tabs -->
  <div class="flex gap-2">
    <div
      v-for="(item, index) in components"
      :key="index"
      @click="setActive(index)"
      :class="[
        'px-4 py-3 transition-all cursor-pointer duration-300',
        active === index
          ? index === 0
            ? 'bg-base-clr text-white rounded-l-lg font-medium shadow-sm'
            : 'bg-base-clr text-white rounded-r-lg font-medium shadow-sm'
          : 'text-ink-subtle hover:text-base-clr',
      ]"
    >
      {{ item.name }}
      <span
        v-if="item.key === 'change-requests' && pendingRequests"
        class="inline-flex justify-center items-center px-1.5 ml-1 min-w-5 h-5 text-xs font-semibold rounded-full bg-warning text-white"
        :aria-label="`${pendingRequests} waiting for review`"
      >
        {{ pendingRequests }}
      </span>
    </div>
  </div>

  <!-- Provider Header -->
  <div
    v-if="providerName"
    class="flex gap-3 items-center px-4 py-2 mx-2 bg-gradient-to-r rounded-xl border shadow-sm from-base-clr/10 to-base-clr/5 border-base-clr/20"
  >
    <!-- Accent -->
    <span
      class="w-3 h-3 rounded-full shadow bg-primary"
    ></span>

    <!-- Text -->
    <h2
      class="text-lg font-semibold tracking-tight text-primary"
    >
      {{ providerName }}
    </h2>
  </div>
</div>


      <div v-if="onServicesTab" class="flex gap-3">
        <div
          tabindex="0"
          class="flex overflow-hidden items-center w-full bg-surface-muted rounded-lg md:m focus-within:border-primary"
        >
          <span
            class="grid place-items-center w-10 h-full text-base-clr"
            v-html="icons.search"
          />
          <input
            v-model="search"
            :placeholder="active === 0 ? 'Search Services' : 'Search Drugs'"
            class="flex-1 py-2 h-full bg-transparent outline-none px-"
          />
        </div>
       
        <div v-if="active === 0" class="flex gap-2 justify-end items-center">
          <button
            @click="openAssignToPackages"
            :disabled="!payerProviderContractUuid"
            title="Assign to Packages"
            aria-label="Assign to Packages"
            class="flex overflow-hidden justify-center items-center px-0 w-12 h-12 text-white whitespace-nowrap bg-success rounded-xl shadow-sm transition-all duration-200 group hover:w-auto hover:px-4 hover:bg-success-strong disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <span class="order-1 text-sm font-bold group-hover:mr-2">A</span>
            <span class="order-2 max-w-0 opacity-0 group-hover:opacity-100 group-hover:max-w-[220px] transition-all duration-200 overflow-hidden mr-0 group-hover:mr-3 text-sm font-semibold">
              Assign to Packages
            </span>
            <span v-html="icons.coverage || icons.briefcase" class="order-3 w-5 h-5 flex-shrink-0"></span>
          </button>

          <!-- No service import, export or add from the provider's list: a provider's services come to the payer
               only through the hub's change requests -->
        </div>
        <div v-else class="flex gap-2">
          <button
            class="flex gap-2 items-center px-6 py-4 text-white whitespace-nowrap rounded-md bg-primary"
            @click="openModal('AddDrug')"
          >
            <i v-html="icons.plus_circle" class=""></i>
            Add Drug
          </button>
          <button
            class="flex gap-2 items-center px-6 py-4 text-white whitespace-nowrap rounded-md bg-primary"
            @click="openModal('Import', 'drug')"
          >
            <i v-html="icons.plus_circle" class=""></i>
            Import Drug
          </button>
        </div>
      </div>
    </div>
    <component
      v-bind="tabProps"
      :is="components[active].component"
      @pending-count="() => changeRequestAlerts.refresh()"
    ></component>

  </div>
</template>
