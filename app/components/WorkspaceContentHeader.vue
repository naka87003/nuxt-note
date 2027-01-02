<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";

defineProps<{
  categoryName: string;
  actions: DropdownMenuItem[][];
}>();
</script>

<template>
  <div
    class="workspace-content-header flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-0"
  >
    <h1 class="max-w-full text-lg font-semibold">
      <UDropdownMenu :items="actions" :content="{ align: 'start' }">
        <UButton
          type="button"
          color="neutral"
          variant="ghost"
          trailing-icon="i-lucide-chevron-down"
          class="max-w-full gap-1 px-1.5 py-0 text-start text-lg font-semibold"
          :ui="{ trailingIcon: 'size-4 shrink-0 text-dimmed' }"
        >
          <span class="min-w-0 wrap-anywhere"><slot name="title" /></span>
        </UButton>
      </UDropdownMenu>
    </h1>
    <p
      class="workspace-content-meta flex max-w-full flex-wrap items-baseline ms-auto gap-x-1 wrap-anywhere text-xs text-dimmed"
    >
      <span>{{ categoryName }}</span>
      <slot name="metadata" />
    </p>
  </div>
</template>
