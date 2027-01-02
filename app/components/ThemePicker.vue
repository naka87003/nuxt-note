<script setup lang="ts">
import {
  defaultThemeColors,
  neutralColors,
  primaryColors,
} from "~/utils/theme";

const appConfig = useAppConfig();

const groups = [
  { key: "primary", label: "Accent color", colors: primaryColors },
  { key: "neutral", label: "Neutral color", colors: neutralColors },
] as const;

function paletteName(color: string) {
  return color === "neutral" ? "old-neutral" : color;
}

// Keep previews out of appConfig so only confirmed choices reach the cookies.
function previewStyles(key: "primary" | "neutral", colors: readonly string[]) {
  const shades = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

  let css = "";

  for (const color of colors) {
    css += `:root:has(.preview-${key}-${color}:hover){`;

    for (const shade of shades) {
      css += `--ui-color-${key}-${shade}:var(--color-${paletteName(color)}-${shade});`;
    }

    css += "}";
  }

  return `@media (hover: hover){${css}}`;
}

useHead({
  style: [
    { textContent: previewStyles("primary", primaryColors) },
    { textContent: previewStyles("neutral", neutralColors) },
  ],
});

function reset() {
  Object.assign(appConfig.ui.colors, defaultThemeColors);
}
</script>

<template>
  <div class="space-y-4">
    <fieldset v-for="group in groups" :key="group.key">
      <legend class="mb-2 text-sm text-muted">{{ group.label }}</legend>
      <div class="grid grid-cols-5 gap-1">
        <button
          v-for="color in group.colors"
          :key="color"
          type="button"
          class="flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-md p-1 text-[10px] capitalize hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
          :class="{
            [`preview-${group.key}-${color}`]: true,
            'bg-elevated': appConfig.ui.colors[group.key] === color,
          }"
          :aria-label="`${group.label}: ${color}`"
          :aria-pressed="appConfig.ui.colors[group.key] === color"
          @click="appConfig.ui.colors[group.key] = color"
        >
          <span
            class="flex size-5 items-center justify-center rounded-full text-white"
            :style="{
              backgroundColor: `var(--color-${paletteName(color)}-500)`,
            }"
          >
            <UIcon
              v-if="appConfig.ui.colors[group.key] === color"
              name="i-lucide-check"
              class="size-3.5"
            />
          </span>
          {{ color }}
        </button>
      </div>
    </fieldset>
    <UButton color="neutral" variant="outline" block @click="reset">
      Reset to default
    </UButton>
  </div>
</template>
