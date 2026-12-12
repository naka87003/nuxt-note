<script setup lang="ts">
import { workspaceToolbarKey } from "~/utils/workspace-toolbar";

const navigation = inject(workspaceToolbarKey, undefined);
const listCollapsed = navigation?.listCollapsed;
const editing = navigation?.editing;
const backTo = navigation?.backTo;

const toggleLabel = computed(() =>
  listCollapsed?.value ? "Show list" : "Hide list",
);
</script>

<template>
  <header class="workspace-toolbar">
    <slot name="leading">
      <template v-if="navigation && !editing">
        <UTooltip :text="toggleLabel" ignore-non-keyboard-focus>
          <UButton
            type="button"
            :icon="
              listCollapsed
                ? 'i-lucide-panel-left-open'
                : 'i-lucide-panel-left-close'
            "
            color="neutral"
            variant="ghost"
            size="sm"
            class="group list-toggle size-8 shrink-0"
            :ui="{
              leadingIcon:
                'size-5 text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
            }"
            :aria-label="toggleLabel"
            :aria-expanded="!listCollapsed"
            :aria-controls="navigation.listId"
            @click="navigation.listCollapsed.value = !listCollapsed"
          />
        </UTooltip>
        <UButton
          :to="backTo"
          icon="i-lucide-arrow-left"
          color="neutral"
          variant="ghost"
          class="mobile-back"
          aria-label="Back to list"
        >
          Back
        </UButton>
      </template>
    </slot>
    <div v-if="$slots.default" class="workspace-toolbar-actions">
      <slot />
    </div>
  </header>
</template>

<style scoped>
.workspace-toolbar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-height: 64px;
  padding: 8px 24px 8px 16px;
  border-bottom: 1px solid var(--ui-border);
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
.mobile-back {
  display: none;
}
@media (max-width: 767px) {
  .workspace-toolbar {
    min-height: 60px;
    padding-inline: 8px 16px;
  }
  .workspace-toolbar :deep(button),
  .workspace-toolbar :deep(a) {
    min-height: 44px;
  }
  .workspace-toolbar .list-toggle {
    display: none;
  }
  .mobile-back {
    display: inline-flex;
    flex-shrink: 0;
  }
}
</style>
