<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import Drawer from "@/components/Drawer.vue";
import NavBar from "@/components/NavBar.vue";
import { useAuthStore } from "@/stores/auth";
import { useBreadcrumb } from "@/stores/breadCrumbsStore";
import navs from "@/config/navs";
import { routeLoading } from "@/router/loading";
import { useChangeRequestAlerts } from "@/stores/changeRequestAlerts";
import { useAuthorizationAlerts } from "@/stores/authorizationAlerts";

const authStore = useAuthStore();
const breadcrumbs = useBreadcrumb();
const route = useRoute();

/* ---------- Responsive sidebar ----------
 * Desktop: icons only, so pages get the width. Hovering (or keyboard focus) opens it over the page
 * without moving it; the pin keeps it open beside the page, remembered in this browser.
 */
const PIN_KEY = "sidebar_pinned";
const desktopQuery = window.matchMedia("(min-width: 1024px)");

const isDesktop = ref(desktopQuery.matches);
const mobileOpen = ref(false);
const pinned = ref(readPinned());
const hovered = ref(false);
const expanded = computed(() => pinned.value || hovered.value);

function readPinned() {
  try {
    return localStorage.getItem(PIN_KEY) === "1";
  } catch {
    return false;
  }
}

function togglePinned() {
  pinned.value = !pinned.value;
  if (!pinned.value) hovered.value = false;
  try {
    localStorage.setItem(PIN_KEY, pinned.value ? "1" : "0");
  } catch {
    /* storage unavailable — keep in memory only */
  }
}

// Short delays, so moving the pointer across the rail doesn't flash it open
let hoverTimer;
function openSidebar() {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => (hovered.value = true), 90);
}
function closeSidebar() {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => (hovered.value = false), 200);
}
function onSidebarFocusOut(e) {
  if (!e.currentTarget.contains(e.relatedTarget)) closeSidebar();
}
// Touch screens have no hover: tapping a group or the logo opens it
function expandNow() {
  clearTimeout(hoverTimer);
  hovered.value = true;
}
function onSidebarNavigate() {
  if (!pinned.value) {
    clearTimeout(hoverTimer);
    hovered.value = false;
  }
}

function onMediaChange(e) {
  isDesktop.value = e.matches;
  if (e.matches) mobileOpen.value = false;
}

function onKeydown(e) {
  if (e.key === "Escape" && mobileOpen.value) mobileOpen.value = false;
}

onMounted(() => {
  desktopQuery.addEventListener("change", onMediaChange);
  document.addEventListener("keydown", onKeydown);
});
onUnmounted(() => {
  clearTimeout(hoverTimer);
  desktopQuery.removeEventListener("change", onMediaChange);
  document.removeEventListener("keydown", onKeydown);
});

// Close the mobile drawer after navigating
watch(
  () => route.fullPath,
  () => {
    mobileOpen.value = false;
  }
);

/* ---------- Provider change requests waiting for review (menu and contract-list badges) ----------
 * Only for users who may read them (the endpoint needs Read_eligible_services); others never call it.
 */
const changeRequestAlerts = useChangeRequestAlerts();
const canSeeChangeRequests = computed(() => {
  const user = authStore.auth?.user;
  const privileges = [
    ...(Array.isArray(user?.privileges) ? user.privileges : []),
    ...(Array.isArray(authStore.user?.authorities) ? authStore.user.authorities : []),
  ].map((p) => String(p).trim());
  return (
    user?.roleName === "Super Admin" ||
    privileges.includes("All Privileges") ||
    privileges.includes("ROLE_Read_eligible_services")
  );
});
watch(
  canSeeChangeRequests,
  (allowed) => (allowed ? changeRequestAlerts.start() : changeRequestAlerts.stop()),
  { immediate: true }
);
onUnmounted(() => changeRequestAlerts.stop());

// Authorizations waiting for a decision (Authorization menu badge), for users who may see authorizations.
const authorizationAlerts = useAuthorizationAlerts();
const canSeeAuthorizations = computed(() => {
  const user = authStore.auth?.user;
  const privileges = [
    ...(Array.isArray(user?.privileges) ? user.privileges : []),
    ...(Array.isArray(authStore.user?.authorities) ? authStore.user.authorities : []),
  ].map((p) => String(p).trim());
  return user?.roleName === "Super Admin" || privileges.includes("All Privileges") || privileges.includes("ROLE_Authorization");
});
watch(
  canSeeAuthorizations,
  (allowed) => (allowed ? authorizationAlerts.start() : authorizationAlerts.stop()),
  { immediate: true }
);
onUnmounted(() => authorizationAlerts.stop());

/* ---------- Navigation filtered by privileges ---------- */
const filteredNavs = computed(() => {
  const user = authStore.auth?.user;
  const roleName = user?.roleName;
  const privileges = Array.isArray(user?.privileges) ? user.privileges : [];
  const authorities = Array.isArray(authStore.user?.authorities)
    ? authStore.user.authorities
    : [];
  const effectivePrivileges = [...privileges, ...authorities]
    .filter(Boolean)
    .map((p) => String(p).trim());
  const userRole = roleName;

  // Helper to check if user has a specific privilege
  const hasPrivilege = (privilege) => {
    if (userRole === "Super Admin" || effectivePrivileges.includes("All Privileges") || effectivePrivileges.includes("ROLE_All Privileges")) {
      return true;
    }
    return effectivePrivileges.includes(`ROLE_${privilege}`) || 
           effectivePrivileges.includes(privilege);
  };

  // Helper to check if user has ALL required privileges (AND logic)
  const hasAllPrivileges = (requiredPrivileges) => {
    if (!requiredPrivileges || requiredPrivileges.length === 0) return true;
    if (userRole === "Super Admin" || effectivePrivileges.includes("All Privileges") || effectivePrivileges.includes("ROLE_All Privileges")) {
      return true;
    }
    return requiredPrivileges.every(priv => hasPrivilege(priv));
  };

  // Helper to check if user has ANY required privileges (OR logic)
  const hasAnyPrivilege = (requiredPrivileges) => {
    if (!requiredPrivileges || requiredPrivileges.length === 0) return true;
    if (userRole === "Super Admin" || effectivePrivileges.includes("All Privileges") || effectivePrivileges.includes("ROLE_All Privileges")) {
      return true;
    }
    return requiredPrivileges.some(priv => hasPrivilege(priv));
  };

  // Helper to get required privileges from a nav item
  const getRequiredPrivileges = (navItem) => {
    if (navItem?.meta?.permissions && Array.isArray(navItem.meta.permissions)) {
      return navItem.meta.permissions;
    }
    if (Array.isArray(navItem?.privilege)) {
      return navItem.privilege;
    }
    return [];
  };

  // Check if user has Manages_Quotation privilege
  const hasManagesQuotation = hasPrivilege("Manages_Quotation");

  return navs
    .map((item) => {
      if (item.navs) {
        const isUnderwriting = item.name === "Underwriting";
        const isQuotationRelated = item.name === "Quotation" || item.name === "Quotation Underwriting";

        // For "Underwriting" section
        if (isUnderwriting) {
          if (hasManagesQuotation) {
            return null;
          }
          
          // Filter children using OR logic
          const filteredChildren = item.navs.filter((child) => {
            const childPrivs = getRequiredPrivileges(child);
            return hasAnyPrivilege(childPrivs);
          });
          
          if (filteredChildren.length === 0) {
            return null;
          }
          
          return {
            ...item,
            navs: filteredChildren
          };
        }

        // For "Quotation" and "Quotation Underwriting"
        if (isQuotationRelated) {
          if (!hasManagesQuotation) {
            return null;
          }
          
          // Filter children using AND logic
          const filteredChildren = item.navs.filter((child) => {
            const childPrivs = getRequiredPrivileges(child);
            return hasAllPrivileges(childPrivs);
          });
          
          if (filteredChildren.length === 0) {
            return null;
          }
          
          return {
            ...item,
            navs: filteredChildren
          };
        }

        // For any other sections
       // For any other sections
const parentPrivs = getRequiredPrivileges(item);
const hasParentAccess = hasAnyPrivilege(parentPrivs); // ← Changed to OR

const filteredChildren = item.navs.filter((child) => {
  const childPrivs = getRequiredPrivileges(child);
  return hasAllPrivileges(childPrivs);
});

if (filteredChildren.length === 0) {
  return null;
}

if (hasParentAccess) {
  return {
    ...item,
    navs: filteredChildren
  };
}

return null;
      } else {
        const requiredPrivs = getRequiredPrivileges(item);
        return hasAllPrivileges(requiredPrivs) ? item : null;
      }
    })
    .filter(Boolean);
});
</script>

<template>
  <div class="flex w-full h-full bg-canvas">
    <!-- Desktop sidebar -->
    <!-- The rail keeps its width in the layout (the full width when pinned); hovering opens the sidebar over the page -->
    <div
      v-if="isDesktop"
      class="relative z-[150] h-full transition-[width] duration-200 ease-out shrink-0"
      :class="pinned ? 'w-drawer-width' : 'w-drawer-collapsed'"
      @mouseenter="openSidebar"
      @mouseleave="closeSidebar"
      @focusin="openSidebar"
      @focusout="onSidebarFocusOut"
    >
      <div
        class="absolute inset-y-0 left-0 h-full transition-[width,box-shadow] duration-200 ease-out"
        :class="[expanded ? 'w-drawer-width' : 'w-drawer-collapsed', { 'shadow-drawer': hovered && !pinned }]"
      >
        <Drawer
          :navs="filteredNavs"
          :collapsed="!expanded"
          :pinned="pinned"
          @toggle-pin="togglePinned"
          @expand="expandNow"
          @navigate="onSidebarNavigate"
        />
      </div>
    </div>

    <!-- Mobile / tablet drawer -->
    <template v-else>
      <Transition name="fade">
        <div
          v-if="mobileOpen"
          class="fixed inset-0 z-[200] bg-slate-900/40"
          aria-hidden="true"
          @click="mobileOpen = false"
        />
      </Transition>
      <Transition name="slide">
        <div
          v-if="mobileOpen"
          class="fixed inset-y-0 left-0 z-[201] w-[min(18rem,85vw)] shadow-pop"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation"
        >
          <Drawer
            :navs="filteredNavs"
            mobile
            @navigate="mobileOpen = false"
            @close="mobileOpen = false"
          />
        </div>
      </Transition>
    </template>

    <!-- Main column -->
    <div class="flex flex-col flex-1 min-w-0 h-full">
      <NavBar
        :breadcrumbs="breadcrumbs"
        :show-menu-button="!isDesktop"
        @open-menu="mobileOpen = true"
      />

      <main
        id="main-content"
        class="overflow-auto relative flex-1 min-w-0 app-scroll"
        :aria-busy="routeLoading || undefined"
      >
        <div
          class="p-3 mx-auto w-full max-w-[1600px] transition-opacity duration-200 sm:p-4 lg:p-6"
          :class="{ 'opacity-60 pointer-events-none': routeLoading }"
        >
          <RouterView />
        </div>

        <!-- Shown while the next page loads -->
        <Transition name="fade">
          <div
            v-if="routeLoading"
            class="flex fixed bottom-6 left-1/2 z-50 gap-2 items-center px-3.5 py-2 text-sm font-medium rounded-full border -translate-x-1/2 shadow-pop bg-surface border-line text-ink-muted lg:left-[calc(50%+var(--drawer-width)/2)]"
            role="status"
          >
            <svg class="w-4 h-4 animate-spin text-primary" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.25" stroke-width="3" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
            </svg>
            Loading…
          </div>
        </Transition>
      </main>
    </div>
  </div>
</template>

<style scoped>
.app-scroll {
  scrollbar-gutter: stable;
}

.fade-enter-active,
.fade-leave-active {
  transition: opacity 180ms ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active,
.slide-leave-active {
  transition: transform 220ms var(--ease-out);
}
.slide-enter-from,
.slide-leave-to {
  transform: translateX(-100%);
}
</style>
