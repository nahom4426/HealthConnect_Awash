// Provider change requests waiting for review: one shared count for the menu badges, the contract lists and
// the Change Requests tab, so they always agree. Refreshed on start, every few minutes, when the window gets
// focus, and right after a reviewer finalizes a request (call refresh()).
import { defineStore } from "pinia";
import { computed, ref } from "vue";
import { getPendingChangeRequestSummary } from "@/features/provider_contracts/change_requests/api/changeRequestApi";

const POLL_MS = 2 * 60 * 1000;
// Switching windows (or into DevTools) fires focus often; refresh on focus at most this often.
const FOCUS_MIN_GAP_MS = 30 * 1000;

export const useChangeRequestAlerts = defineStore("changeRequestAlerts", () => {
  const total = ref(0);
  const byContract = ref({});
  const byContractStatus = ref({});
  const loaded = ref(false);
  let inFlight = null;
  let timer = null;
  let lastRefreshAt = 0;

  async function refresh() {
    if (inFlight) return inFlight;
    lastRefreshAt = Date.now();
    inFlight = getPendingChangeRequestSummary()
      .then((summary) => {
        // null = could not read it (no permission, offline): keep the last known numbers.
        if (!summary) return;
        total.value = Number(summary.total) || 0;
        byContract.value = summary.byContract || {};
        byContractStatus.value = summary.byContractStatus || {};
        loaded.value = true;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  function onFocus() {
    if (Date.now() - lastRefreshAt >= FOCUS_MIN_GAP_MS) refresh();
  }

  /** Start background refreshes (idempotent). */
  function start() {
    if (timer) return;
    refresh();
    timer = setInterval(refresh, POLL_MS);
    window.addEventListener("focus", onFocus);
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
    window.removeEventListener("focus", onFocus);
  }

  /** Waiting requests of one contract. */
  const countFor = (contractUuid) => (contractUuid ? Number(byContract.value[contractUuid]) || 0 : 0);

  /** Waiting requests on contracts in any of these statuses (e.g. ["ACTIVE"]). */
  const countForStatuses = (statuses = []) =>
    statuses.reduce((sum, s) => sum + (Number(byContractStatus.value[s]) || 0), 0);

  const hasAny = computed(() => total.value > 0);

  return { total, byContract, byContractStatus, loaded, hasAny, refresh, start, stop, countFor, countForStatuses };
});
