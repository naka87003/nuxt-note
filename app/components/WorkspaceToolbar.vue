<template>
  <header
    class="workspace-toolbar"
    :class="{ 'workspace-toolbar-with-details': $slots.details }"
  >
    <div class="workspace-toolbar-row">
      <slot name="leading" />
      <slot name="details" />
      <div v-if="$slots.default" class="workspace-toolbar-actions">
        <slot />
      </div>
    </div>
  </header>
</template>

<style scoped>
.workspace-toolbar {
  flex: none;
  padding-inline: 16px 24px;
  border-bottom: 1px solid var(--ui-border);
}
.workspace-toolbar-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 64px;
  padding-block: 8px;
}
.workspace-toolbar-with-details .workspace-toolbar-row {
  min-height: 52px;
  padding-block: 4px;
}
.workspace-toolbar-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  min-width: 0;
  margin-inline-start: auto;
}
@media (width < 768px) {
  .workspace-toolbar {
    padding-inline: 8px 16px;
  }
  .workspace-toolbar-row {
    min-height: 60px;
  }
  .workspace-toolbar-actions :deep(button),
  .workspace-toolbar-actions :deep(a) {
    min-height: 44px;
  }
}
</style>
