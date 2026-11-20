// Picks up a new deploy without the user refreshing by hand.
//
// Every build writes /version.json and bakes the same id into the code (__APP_VERSION__, see the
// app-version plugin in vite.config). The app compares the two every few minutes, when the tab gets focus
// and when the user moves between pages. When a newer build is live:
//   - the next page change loads that page fresh (so nothing typed on the current page is lost), and
//   - a small banner offers "Reload" right away for anyone who stays on one page.
// A lazy page chunk that no longer exists after a deploy ("Failed to fetch dynamically imported module")
// reloads the page once instead of leaving it stuck.

const CHECK_EVERY_MS = 5 * 60 * 1000;
const MIN_GAP_MS = 60 * 1000;
const RELOAD_KEY = "app-update-reloaded-at";

function reloadOnce(url) {
  // Guard against a reload loop if the server itself is broken.
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 15000) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    /* storage unavailable: still reload */
  }
  if (url) window.location.assign(url);
  else window.location.reload();
  return true;
}

function isStaleChunkError(error) {
  const msg = String(error?.message || error || "");
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed/i.test(msg);
}

function showBanner() {
  if (document.getElementById("app-update-banner")) return;
  const bar = document.createElement("div");
  bar.id = "app-update-banner";
  bar.setAttribute("role", "status");
  bar.style.cssText =
    "position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:12px;" +
    "align-items:center;padding:10px 14px;border-radius:12px;background:#1f2937;color:#fff;font:500 14px/1.3 system-ui,sans-serif;" +
    "box-shadow:0 8px 24px rgba(0,0,0,.25);max-width:calc(100vw - 32px)";
  const text = document.createElement("span");
  text.textContent = "A new version is available.";
  const reload = document.createElement("button");
  reload.type = "button";
  reload.textContent = "Reload";
  reload.style.cssText = "padding:6px 12px;border-radius:8px;border:0;background:#fff;color:#111827;font-weight:600;cursor:pointer";
  reload.addEventListener("click", () => window.location.reload());
  const close = document.createElement("button");
  close.type = "button";
  close.setAttribute("aria-label", "Dismiss");
  close.textContent = "×";
  close.style.cssText = "padding:0 4px;border:0;background:transparent;color:#d1d5db;font-size:18px;cursor:pointer";
  close.addEventListener("click", () => bar.remove());
  bar.append(text, reload, close);
  document.body.appendChild(bar);
}

export function installAppUpdates(router) {
  // Stale lazy chunks right after a deploy: reload once (also in development it does no harm).
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnce()) event.preventDefault();
  });
  router.onError((error, to) => {
    if (isStaleChunkError(error)) reloadOnce(to?.fullPath ? router.resolve(to.fullPath).href : undefined);
  });

  // eslint-disable-next-line no-undef
  const current = typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : null;
  if (!import.meta.env.PROD || !current) return;

  let newerVersion = null;
  let lastCheck = 0;
  let inFlight = false;

  async function check() {
    if (inFlight || newerVersion) return;
    inFlight = true;
    lastCheck = Date.now();
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const { version } = await res.json();
      if (version && version !== current) {
        newerVersion = version;
        showBanner();
      }
    } catch {
      /* offline or server busy: try again later */
    } finally {
      inFlight = false;
    }
  }

  const checkIfDue = () => {
    if (Date.now() - lastCheck >= MIN_GAP_MS) check();
  };

  setInterval(check, CHECK_EVERY_MS);
  window.addEventListener("focus", checkIfDue);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") checkIfDue();
  });

  // A newer build is live: open the next page fresh instead of inside the old code.
  router.beforeEach((to, from) => {
    if (newerVersion && from.matched.length) {
      window.location.assign(router.resolve(to.fullPath).href);
      return false;
    }
    return true;
  });
  router.afterEach(checkIfDue);
}
