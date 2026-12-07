// Authorizations providers requested that are not decided yet: one shared count for the menu badge and the
// Authorization page. Refreshed on start, every few minutes, on window focus, and after a status change.
import { defineStore } from "pinia";
import { ref } from "vue";
import { getRequestedAuthorizationSummary } from "@/features/authorization/api/authorizationApi";

const POLL_MS = 2 * 60 * 1000;
// Switching windows (or into DevTools) fires focus often; refresh on focus at most this often.
const FOCUS_MIN_GAP_MS = 30 * 1000;

export const useAuthorizationAlerts = defineStore("authorizationAlerts", () => {
  const requested = ref(0);
  const loaded = ref(false);
  let inFlight = null;
  let timer = null;
  let lastRefreshAt = 0;

  async function refresh() {
    if (inFlight) return inFlight;
    lastRefreshAt = Date.now();
    inFlight = getRequestedAuthorizationSummary()
      .then((summary) => {
        if (!summary) return; // keep the last known number
        requested.value = Number(summary.total) || 0;
        loaded.value = true;
      })
      .finally(() => {
        inFlight = null;
      });
    return inFlight;
  }

  const onFocus = () => {
    if (Date.now() - lastRefreshAt >= FOCUS_MIN_GAP_MS) refresh();
  };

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

  return { requested, loaded, refresh, start, stop };
});
