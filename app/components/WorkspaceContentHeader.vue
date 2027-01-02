<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import { workspaceListNavigationKey } from "~/utils/workspace-list-navigation";

defineProps<{
  categoryName: string;
  actions: DropdownMenuItem[][];
  actionsLabel: string;
}>();

const listNavigation = inject(workspaceListNavigationKey, null);
const listCollapsed = listNavigation?.collapsed;

const listToggleLabel = computed(() =>
  listCollapsed?.value ? "Show list" : "Hide list",
);
</script>

<template>
  <div class="workspace-content-header flex min-w-0 flex-1 items-center gap-2">
    <UTooltip
      v-if="listNavigation"
      :text="listToggleLabel"
      ignore-non-keyboard-focus
    >
      <UButton
        type="button"
        color="neutral"
        variant="ghost"
        class="group workspace-list-toggle size-9 shrink-0"
        :icon="
          listCollapsed
            ? 'i-lucide-panel-left-open'
            : 'i-lucide-panel-left-close'
        "
        :ui="{
          leadingIcon:
            'text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
        }"
        :aria-label="listToggleLabel"
        :aria-controls="listNavigation.listId"
        :aria-expanded="!listCollapsed"
        @click="listNavigation.collapsed.value = !listCollapsed"
      />
    </UTooltip>
    <UButton
      v-if="listNavigation"
      :to="listNavigation.backTo.value"
      color="neutral"
      variant="ghost"
      class="workspace-list-back size-11 shrink-0"
      icon="i-lucide-arrow-left"
      aria-label="Back to list"
    />
    <p
      class="workspace-content-meta flex min-w-0 flex-1 flex-wrap items-baseline gap-x-1 text-start wrap-anywhere text-xs text-dimmed"
    >
      <span>{{ categoryName }}</span>
      <slot name="metadata" />
    </p>
    <UDropdownMenu :items="actions" :content="{ align: 'end' }">
      <UButton
        type="button"
        color="neutral"
        variant="ghost"
        icon="i-lucide-ellipsis-vertical"
        class="size-9 shrink-0"
        :aria-label="actionsLabel"
      />
    </UDropdownMenu>
  </div>
</template>

<style scoped>
.workspace-list-back {
  display: none;
}
@media (width < 768px) {
  .workspace-list-toggle {
    display: none;
  }
  .workspace-list-back {
    display: inline-flex;
  }
}
</style>
