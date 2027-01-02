<template>
  <UPopover :content="{ align: 'end' }">
    <UButton
      icon="i-lucide-palette"
      color="primary"
      variant="ghost"
      size="xl"
      class="size-11 justify-center"
      aria-label="Customize theme colors"
    />
    <template #content>
      <div
        class="max-h-(--reka-popover-content-available-height) w-80 max-w-[calc(100vw-2rem)] overflow-y-auto p-4"
      >
        <h2 class="mb-4 font-bold text-highlighted">Theme colors</h2>
        <ThemePicker />
      </div>
    </template>
  </UPopover>
</template>
