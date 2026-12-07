<script setup>
import { computed, ref, watch } from "vue";
import { RouterLink, useRoute } from "vue-router";
import { useChangeRequestAlerts } from "@/stores/changeRequestAlerts";
import { useAuthorizationAlerts } from "@/stores/authorizationAlerts";

const props = defineProps({
  item: { type: Object, required: true },
  collapsed: { type: Boolean, default: false },
  depth: { type: Number, default: 0 },
});

const emit = defineEmits(["navigate", "expand-sidebar"]);

const route = useRoute();

const matches = (path) => !!path && (route.path === path || route.path.startsWith(`${path}/`));

const children = computed(() => (Array.isArray(props.item.navs) ? props.item.navs : []));
const isGroup = computed(() => children.value.length > 0);
const isActive = computed(() =>
  isGroup.value ? children.value.some((c) => matches(c.path)) : matches(props.item.path)
);

const open = ref(isActive.value);
// Open the group that contains the current page when navigating to it
watch(isActive, (active) => {
  if (active) open.value = true;
});

function toggleGroup() {
  if (props.collapsed) {
    open.value = true;
    emit("expand-sidebar");
    return;
  }
  open.value = !open.value;
}

const panelId = `nav-group-${Math.random().toString(36).slice(2, 9)}`;

// Count badge from navs.js `badge`:
//   { kind: "changeRequests", contractStatuses? }  provider change requests waiting for review
//   { kind: "authorizations" }                      authorizations requested and not decided yet
const changeRequestAlerts = useChangeRequestAlerts();
const authorizationAlerts = useAuthorizationAlerts();
const badgeCount = computed(() => {
  const badge = props.item.badge;
  if (badge?.kind === "authorizations") return authorizationAlerts.requested;
  if (badge?.kind !== "changeRequests") return 0;
  return badge.contractStatuses?.length
    ? changeRequestAlerts.countForStatuses(badge.contractStatuses)
    : changeRequestAlerts.total;
});
const badgeText = computed(() => (badgeCount.value > 99 ? "99+" : String(badgeCount.value)));
const badgeLabel = computed(() => {
  const n = badgeCount.value;
  return props.item.badge?.kind === "authorizations"
    ? `${n} authorization request${n === 1 ? "" : "s"} waiting for a decision`
    : `${n} change request${n === 1 ? "" : "s"} waiting for review`;
});
</script>

<template>
  <li v-privilage="item.meta?.permissions">
    <!-- Group -->
    <template v-if="isGroup">
      <button
        type="button"
        class="nav-item"
        :class="{ 'nav-item--group-active': isActive, 'justify-center': collapsed }"
        :aria-expanded="collapsed ? undefined : open"
        :aria-controls="collapsed ? undefined : panelId"
        :title="collapsed ? item.name : undefined"
        @click="toggleGroup"
      >
        <span class="relative nav-icon" aria-hidden="true">
          <span class="contents" v-html="item.icon" />
          <span v-if="badgeCount && collapsed" class="nav-badge-dot" />
        </span>
        <template v-if="!collapsed">
          <span class="flex-1 text-left truncate">{{ item.name }}</span>
          <span v-if="badgeCount" class="nav-badge" role="status" :aria-label="badgeLabel" :title="badgeLabel">{{ badgeText }}</span>
          <svg
            class="w-4 h-4 transition-transform duration-200 shrink-0 text-ink-subtle"
            :class="{ 'rotate-90': open }"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m8 5 5 5-5 5" />
          </svg>
        </template>
        <span v-else class="sr-only">{{ item.name }}</span>
      </button>

      <div v-if="!collapsed" class="nav-collapse" :class="{ 'nav-collapse--open': open }">
        <div class="overflow-hidden min-h-0" :inert="!open || undefined">
          <ul :id="panelId" class="flex flex-col gap-0.5 py-1 pl-3 ml-[1.375rem] border-l border-line">
            <SidebarItem
              v-for="child in children"
              :key="child.path || child.name"
              :item="child"
              :depth="depth + 1"
              @navigate="emit('navigate')"
            />
          </ul>
        </div>
      </div>
    </template>

    <!-- Link -->
    <RouterLink
      v-else-if="item.path"
      :to="item.path"
      class="nav-item"
      :class="{ 'nav-item--active': isActive, 'justify-center': collapsed, 'nav-item--child': depth > 0 }"
      :aria-current="isActive ? 'page' : undefined"
      :title="collapsed ? item.name : undefined"
      @click="emit('navigate')"
    >
      <span v-if="depth === 0" class="relative nav-icon" aria-hidden="true">
        <span class="contents" v-html="item.icon" />
        <span v-if="badgeCount && collapsed" class="nav-badge-dot" />
      </span>
      <span v-if="!collapsed" class="flex-1 truncate">{{ item.name }}</span>
      <span v-else class="sr-only">{{ item.name }}</span>
      <span v-if="badgeCount && !collapsed" class="nav-badge" role="status" :aria-label="badgeLabel" :title="badgeLabel">{{ badgeText }}</span>
    </RouterLink>
  </li>
</template>

<style>
.nav-item {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 2.375rem;
  padding: 0 0.75rem;
  border-radius: 0.5rem;
  font-size: 0.875rem;
  font-weight: 500;
  color: rgb(var(--ink-muted));
  transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
}
.nav-item:hover {
  background-color: rgb(var(--ink) / 0.045);
  color: rgb(var(--ink));
}
.nav-item:focus-visible {
  outline: 2px solid rgb(var(--primary) / 0.7);
  outline-offset: -2px;
}
.nav-item--child {
  min-height: 2.125rem;
  font-weight: 450;
}
.nav-item--active,
.nav-item--active:hover {
  background-color: rgb(var(--primary) / 0.08);
  color: rgb(var(--primary));
  font-weight: 600;
}
.nav-item--group-active {
  color: rgb(var(--ink));
}
.nav-item--group-active .nav-icon {
  color: rgb(var(--primary));
}

.nav-icon {
  display: grid;
  place-items: center;
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
}
.nav-icon svg {
  width: 1.125rem;
  height: 1.125rem;
}

/* "Waiting for review" count (provider change requests) */
.nav-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.25rem;
  height: 1.25rem;
  padding: 0 0.375rem;
  border-radius: 9999px;
  background-color: rgb(220 38 38);
  color: #fff;
  font-size: 0.6875rem;
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}
.nav-badge-dot {
  position: absolute;
  top: -0.125rem;
  right: -0.125rem;
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 9999px;
  background-color: rgb(220 38 38);
  box-shadow: 0 0 0 2px rgb(var(--surface, 255 255 255));
}

/* Animated expand/collapse without measuring heights */
.nav-collapse {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows var(--duration-base) var(--ease-out);
}
.nav-collapse--open {
  grid-template-rows: 1fr;
}
</style>
