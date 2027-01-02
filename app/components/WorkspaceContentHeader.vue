<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";

defineProps<{
  categoryName: string;
  actions: DropdownMenuItem[][];
  actionsLabel: string;
}>();
</script>

<template>
  <div class="workspace-content-header flex min-w-0 flex-1 items-center gap-2">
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
