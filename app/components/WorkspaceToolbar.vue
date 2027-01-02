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
  <header
    class="workspace-toolbar"
    :class="{ 'workspace-toolbar-with-details': $slots.details }"
  >
    <div class="workspace-toolbar-row">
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
.mobile-back {
  display: none;
}
@media (max-width: 767px) {
  .workspace-toolbar {
    padding-inline: 8px 16px;
  }
  .workspace-toolbar-row {
    min-height: 60px;
  }
  .workspace-toolbar-row :deep(button),
  .workspace-toolbar-row :deep(a) {
    min-height: 44px;
  }
  .workspace-toolbar-row .list-toggle {
    display: none;
  }
  .mobile-back {
    display: inline-flex;
    flex-shrink: 0;
  }
}
</style>
