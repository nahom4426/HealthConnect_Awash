<script setup lang="ts">
import icons from "@/utils/icons";
import { type PropType, computed, useAttrs, useSlots } from "vue";

defineOptions({ inheritAttrs: false });

const attrs = useAttrs();
const slots = useSlots();

const props = defineProps({
  pending: {
    type: Boolean,
    default: false,
  },
  disabled: {
    type: Boolean,
    default: false,
  },
  size: {
    type: String as PropType<"xs" | "sm" | "md" | "lg" | "xl" | "icon">,
    default: "md",
  },
  variant: {
    type: String as PropType<
      "primary" | "secondary" | "ghost" | "outline" | "destructive" | "success" | "link" | "elevated"
    >,
    // No default: when unset, the legacy 'type' prop picks the style
    default: undefined,
  },
  // Legacy 'type' prop support for backward compatibility
  type: {
    type: String as PropType<
      "primary" | "secondary" | "link" | "elevated" | "danger" | "edge-primary" | "ghost" | "outline" | "destructive" | "success"
    >,
  },
  iconOnly: {
    type: Boolean,
    default: false,
  },
  fullWidth: {
    type: Boolean,
    default: false,
  },
  rounded: {
    type: String as PropType<"default" | "full" | "none">,
    default: "default",
  },
});

const nativeButtonType = computed(() => {
  const fromHtmlType = (attrs as any)?.["html-type"] || (attrs as any)?.htmlType;
  // Native type comes only from html-type; 'type' is the legacy style prop (unchanged behaviour)
  if (fromHtmlType) return fromHtmlType;
  return "button";
});

// type="button"/"submit"/"reset" is the native type, not a style
const NATIVE_TYPES = ["button", "submit", "reset"];

// Resolve variant from new 'variant' prop or legacy 'type' prop
const resolvedVariant = computed(() => {
  const legacy = props.type && !NATIVE_TYPES.includes(props.type as string) ? props.type : undefined;
  const v = props.variant || legacy || "primary";
  // Map legacy names
  if (v === "danger") return "destructive";
  if (v === "edge-primary") return "outline";
  return v;
});

// Detect icon-only mode (explicit prop OR single icon slot with no text)
const isIconOnly = computed(() => props.iconOnly || props.size === "icon");

// Size classes
const sizeClasses = computed(() => {
  if (isIconOnly.value) {
    const iconSizes: Record<string, string> = {
      xs: "w-7 h-7 text-xs",
      sm: "w-8 h-8 text-sm",
      md: "w-9 h-9 text-sm",
      lg: "w-10 h-10 text-base",
      xl: "w-12 h-12 text-lg",
      icon: "w-9 h-9 text-sm",
    };
    return iconSizes[props.size] || iconSizes.md;
  }

  const sizes: Record<string, string> = {
    xs: "h-7 px-2.5 text-xs gap-1",
    sm: "h-8 px-3 text-xs gap-1.5",
    md: "h-9 px-4 text-sm gap-2",
    lg: "h-10 px-5 text-sm gap-2",
    xl: "h-12 px-6 text-base gap-2.5",
    icon: "w-9 h-9 text-sm",
  };
  return sizes[props.size] || sizes.md;
});

// Variant classes
const variantClasses = computed(() => {
  const variants: Record<string, string> = {
    primary:
      "bg-primary text-white shadow-xs hover:bg-primary/90 hover:shadow-soft active:shadow-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2",
    secondary:
      "bg-secondary text-white shadow-xs hover:bg-secondary/90 hover:shadow-soft active:shadow-none focus-visible:ring-2 focus-visible:ring-secondary/50 focus-visible:ring-offset-2",
    ghost:
      "bg-transparent text-ink-muted hover:bg-surface-muted active:bg-line focus-visible:ring-2 focus-visible:ring-line-strong focus-visible:ring-offset-1",
    outline:
      "bg-white text-ink-muted border border-line shadow-xs hover:bg-surface-muted hover:border-line-strong active:bg-surface-muted focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1",
    destructive:
      "bg-error text-white shadow-xs hover:bg-error hover:shadow-soft active:shadow-none focus-visible:ring-2 focus-visible:ring-error/50 focus-visible:ring-offset-2",
    success:
      "bg-success text-white shadow-xs hover:bg-success hover:shadow-soft active:shadow-none focus-visible:ring-2 focus-visible:ring-success/50 focus-visible:ring-offset-2",
    link:
      "bg-transparent text-primary underline-offset-4 hover:underline hover:text-primary/80 p-0 h-auto",
    elevated:
      "bg-white text-ink-muted shadow-soft border border-line hover:shadow-medium hover:border-line active:shadow-xs focus-visible:ring-2 focus-visible:ring-line-strong focus-visible:ring-offset-1",
  };
  return variants[resolvedVariant.value] || variants.primary;
});

// The caller's class, flattened to a list (string, array or object syntax)
function flattenClass(value: any): string[] {
  if (!value) return [];
  if (typeof value === "string") return value.split(/\s+/).filter(Boolean);
  if (Array.isArray(value)) return value.flatMap(flattenClass);
  if (typeof value === "object") return Object.keys(value).filter((k) => value[k]).flatMap(flattenClass);
  return [];
}

const callerClasses = computed(() => flattenClass((attrs as any).class));

const TEXT_NON_COLOR = /^text-(xs|sm|base|lg|xl|\dxl|left|center|right|justify|start|end|wrap|nowrap|ellipsis|clip|balance|pretty)$/;

// Which colour group a class belongs to (per modifier), or null when it isn't a colour
function colorGroup(cls: string): string | null {
  const parts = cls.replace(/^!/, "").split(":");
  const base = parts.pop() as string;
  const mods = parts.join(":");
  if (/^bg-(?!opacity|clip|fixed|local|scroll|repeat|no-repeat|cover|contain|center|top|bottom|left|right|gradient|none|origin)/.test(base)) return `${mods}|bg`;
  if (base.startsWith("text-") && !TEXT_NON_COLOR.test(base) && !/^text-\[\d/.test(base)) return `${mods}|text`;
  if (/^border-(?!\d|0|x|y|t|b|l|r|s|e|solid|dashed|dotted|double|none|collapse|separate|spacing)/.test(base)) return `${mods}|border`;
  if (base === "border" || /^border-(\d|x|y|t|b|l|r)/.test(base)) return `${mods}|border-width`;
  if (base.startsWith("shadow")) return `${mods}|shadow`;
  return null;
}

// Variant classes minus any colour the caller sets itself, so the caller's colours win
const mergedVariantClasses = computed(() => {
  const callerGroups = new Set(callerClasses.value.map(colorGroup).filter(Boolean));
  if (!callerGroups.size) return variantClasses.value;
  // A caller background replaces the variant's hover background too
  const callerSetsBg = callerGroups.has("|bg");
  // A coloured (non-white) caller text with no caller background would sit on the filled
  // variant colour (e.g. green on brown): drop the fill and use a light hover instead
  const callerTextOnly =
    !callerSetsBg &&
    callerClasses.value.some((c) => colorGroup(c) === "|text" && !/text-white$/.test(c));
  const kept = variantClasses.value
    .split(/\s+/)
    .filter((cls) => {
      const g = colorGroup(cls);
      if (!g) return true;
      if (callerGroups.has(g)) return false;
      if ((callerSetsBg || callerTextOnly) && g === "hover|bg") return false;
      if (callerTextOnly && (g === "|bg" || g === "|shadow" || g === "hover|shadow")) return false;
      return true;
    });
  if (callerTextOnly) kept.push("bg-transparent", "hover:bg-surface-muted");
  return kept.join(" ");
});

// Everything except class goes straight onto the <button>
const passthroughAttrs = computed(() => {
  const { class: _class, ...rest } = attrs as any;
  return rest;
});

// Rounded classes
const roundedClasses = computed(() => {
  const r: Record<string, string> = {
    default: "rounded-lg",
    full: "rounded-full",
    none: "rounded-none",
  };
  return r[props.rounded] || r.default;
});

// Combined button classes
const buttonClasses = computed(() => {
  return [
    // Base
    "inline-flex items-center justify-center font-medium",
    "transition-all duration-150 ease-smooth",
    "select-none whitespace-nowrap",
    "outline-none",
    // Active press
    "active:scale-[0.97]",
    // Size
    sizeClasses.value,
    // Variant (colours the caller sets itself are left out)
    mergedVariantClasses.value,
    // Rounded
    roundedClasses.value,
    // Full width
    props.fullWidth ? "w-full" : "",
    // Disabled
    (props.disabled || props.pending) ? "opacity-50 pointer-events-none cursor-not-allowed" : "cursor-pointer",
    // Caller's own classes last
    (attrs as any).class,
  ];
});
</script>

<template>
  <button
    v-bind="passthroughAttrs"
    :type="nativeButtonType"
    :class="buttonClasses"
    :disabled="disabled || pending"
    :aria-disabled="disabled || pending"
    :aria-busy="pending"
  >
    <!-- Loading State -->
    <template v-if="pending">
      <svg
        class="animate-spin"
        :class="isIconOnly ? 'w-4 h-4' : 'w-4 h-4'"
        xmlns="http://www.w3.org/2000/svg"
        fill="none"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3" />
        <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
      </svg>
      <span v-if="!isIconOnly" class="ml-1.5">Loading...</span>
    </template>

    <!-- Default Content -->
    <template v-else>
      <slot />
    </template>
  </button>
</template>
