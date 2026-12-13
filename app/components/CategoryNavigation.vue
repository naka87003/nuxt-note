<script setup lang="ts">
import type { DropdownMenuItem, TabsItem } from "@nuxt/ui";
import type { CategoriesResponse } from "#shared/types/workspace";
import { sortCategoriesByCount } from "#shared/utils/categories";

const props = defineProps<{
  data: CategoriesResponse | null | undefined;
  loading: boolean;
  failed: boolean;
  drawer?: boolean;
}>();

const emit = defineEmits<{
  select: [filter: string];
  switch: [mode: string];
  create: [];
  rename: [id: string, name: string];
  delete: [id: string, name: string];
  retry: [];
}>();

const { mode, filter } = useWorkspace();

const initialLoading = computed(() => props.loading && !props.data);

const sortedCategories = computed(() =>
  sortCategoriesByCount(props.data?.items ?? []),
);

const footerSummary = computed(() => {
  const { data } = props;
  if (!data) return;

  const itemCount = data.totals[mode.value];
  const categoryCount = data.items.length;

  const itemLabel =
    itemCount === 1 ? (mode.value === "notes" ? "note" : "chat") : mode.value;

  const categoryLabel = categoryCount === 1 ? "category" : "categories";

  return `${itemCount} ${itemLabel} · ${categoryCount} ${categoryLabel}`;
});

const tabs: TabsItem[] = [
  { label: "Notes", value: "notes", icon: "i-lucide-file-text" },
  { label: "Chats", value: "chats", icon: "i-lucide-message-circle" },
];

const navigation = computed(() => [
  {
    id: "all",
    name: mode.value === "notes" ? "All notes" : "All chats",
    count: props.data?.totals[mode.value] ?? 0,
    icon: "i-lucide-files",
  },
  {
    id: "uncategorized",
    name: "Uncategorized",
    count: props.data?.uncategorized[mode.value] ?? 0,
    icon: "i-lucide-folder",
  },
]);

function categoryMenuItems(
  category: CategoriesResponse["items"][number],
): DropdownMenuItem[] {
  return [
    {
      label: "Rename",
      icon: "i-lucide-pencil",
      onSelect: () => emit("rename", category.id, category.name),
    },
    {
      label: "Delete category",
      icon: "i-lucide-trash-2",
      onSelect: () => emit("delete", category.id, category.name),
    },
  ];
}
</script>

<template>
  <div class="category-navigation" :class="{ 'in-drawer': drawer }">
    <nav aria-label="Categories" class="category-scroll">
      <UAlert
        v-if="failed"
        title="Could not load categories"
        color="error"
        class="mb-3"
      >
        <template #description>
          <UButton variant="link" color="neutral" @click="emit('retry')">
            Try again
          </UButton>
        </template>
      </UAlert>
      <button
        v-for="item in navigation"
        :key="item.id"
        class="category-item"
        :class="{ active: filter === item.id }"
        :aria-current="filter === item.id ? 'page' : undefined"
        @click="emit('select', item.id)"
      >
        <UIcon :name="item.icon" class="size-5 shrink-0" />
        <span class="flex-1 text-left">
          {{ item.name }}
        </span>
        <span v-if="data || initialLoading" class="category-count">
          {{ initialLoading ? "…" : item.count }}
        </span>
      </button>
      <h2 class="mt-5 mb-2 text-sm font-semibold">Categories</h2>
      <div v-if="initialLoading" role="status">
        <span class="sr-only">Loading categories…</span>
        <div
          v-for="row in 2"
          :key="row"
          class="category-item"
          aria-hidden="true"
        >
          <USkeleton class="size-5 shrink-0 motion-reduce:animate-none" />
          <USkeleton class="h-3 w-1/2 motion-reduce:animate-none" />
        </div>
      </div>
      <div
        v-for="category in sortedCategories"
        :key="category.id"
        class="category-row"
      >
        <button
          class="category-item min-w-0 flex-1"
          :class="{ active: filter === category.id }"
          :aria-current="filter === category.id ? 'page' : undefined"
          :title="category.name"
          @click="emit('select', category.id)"
        >
          <UIcon name="i-lucide-folder" class="size-5 shrink-0" />
          <span class="flex-1 truncate text-left">{{ category.name }}</span>
          <span class="category-count">{{ category._count[mode] }}</span>
        </button>
        <UDropdownMenu :items="categoryMenuItems(category)">
          <UButton
            icon="i-lucide-ellipsis"
            color="neutral"
            variant="ghost"
            class="category-menu"
            :aria-label="`Manage ${category.name}`"
          />
        </UDropdownMenu>
      </div>
      <UButton
        color="neutral"
        variant="soft"
        icon="i-lucide-plus"
        block
        class="mt-3 font-bold"
        :class="{ 'min-h-11': drawer }"
        @click="emit('create')"
      >
        New category
      </UButton>
    </nav>
    <footer class="category-footer">
      <p v-if="footerSummary" class="mb-3 text-xs text-dimmed">
        {{ footerSummary }}
      </p>
      <div v-else-if="initialLoading" class="mb-3 py-0.5" aria-hidden="true">
        <USkeleton class="h-3 w-28 motion-reduce:animate-none" />
      </div>
      <UTabs
        :model-value="mode"
        :items="tabs"
        variant="pill"
        color="primary"
        size="sm"
        :content="false"
        :ui="{
          list: drawer ? 'py-0' : undefined,
          trigger: drawer ? 'min-h-11 flex-1' : 'flex-1',
        }"
        @update:model-value="emit('switch', String($event))"
      />
    </footer>
  </div>
</template>

<style scoped>
.category-navigation {
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 16px 0;
}
.category-scroll {
  flex: 1;
  min-height: 0;
  padding-inline: 16px;
  overflow-y: auto;
}
.category-item {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  min-height: 32px;
  padding: 6px 10px;
  border-radius: 6px;
  font-size: 14px;
  line-height: 20px;
  font-weight: 500;
  color: var(--ui-text-muted);
}
button.category-item {
  cursor: pointer;
}
button.category-item:hover,
.category-item.active {
  background: var(--ui-bg-elevated);
}
.category-item.active {
  color: var(--ui-primary);
}
.category-count {
  color: var(--ui-text-dimmed);
  font-size: 12px;
  font-weight: 400;
}
.category-row {
  display: flex;
  align-items: center;
}
.category-menu {
  width: 28px;
  height: 32px;
  flex-shrink: 0;
}
.category-footer {
  flex-shrink: 0;
  padding: 16px 16px 0;
}
.in-drawer {
  padding-bottom: max(16px, env(safe-area-inset-bottom));
}
.in-drawer .category-item,
.in-drawer .category-menu {
  min-height: 44px;
}
.category-item:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}
.in-drawer .category-menu {
  min-width: 44px;
}
</style>
