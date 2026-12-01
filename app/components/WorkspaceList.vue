<script setup lang="ts">
import { useEventListener } from "@vueuse/core";
import { INPUT_LIMITS } from "#shared/utils/input-limits";
import { groupNotesByUpdatedAt } from "#shared/utils/note-date-groups";
import type {
  CategoriesResponse,
  WorkspaceItem,
} from "#shared/types/workspace";

const props = defineProps<{
  items: WorkspaceItem[];
  heading: string;
  loading: boolean;
  failed: boolean;
  editing?: boolean;
  hasContent?: boolean;
  referenceDate?: string;
}>();

const emit = defineEmits<{ retry: [] }>();

const { mode, current, location, filter, createLocation } = useWorkspace();

const { data: categories } = useNuxtData<CategoriesResponse>(
  "workspace-categories",
);

const route = useRoute();
const searchInput = useTemplateRef("searchInput");
const hideListButton = useTemplateRef("hideListButton");
const showListButton = useTemplateRef("showListButton");
const listCollapsed = ref(false);
const now = ref(new Date().toISOString());

const referenceDate = computed(
  () => new Date(props.referenceDate ?? now.value),
);

const itemCountLabel = computed(() => `${props.items.length} ${mode.value}`);
const searchLabel = computed(() => `Search ${mode.value}`);

const searchPlaceholder = computed(() =>
  filter.value === "all"
    ? `${searchLabel.value}…`
    : `Search in ${props.heading}…`,
);

const searchAriaLabel = computed(
  () => `${searchLabel.value}: ${props.heading}`,
);

const listDescription = computed(() =>
  current.value.search
    ? `Searching ${props.heading}`
    : "Grouped by last updated",
);

const emptyMessage = computed(() =>
  current.value.search ? "No results found." : `No ${mode.value} here yet.`,
);

const untitledLabel = computed(() =>
  mode.value === "notes" ? "Untitled note" : "Untitled chat",
);

const groups = computed(() =>
  current.value.search
    ? [{ label: "Search results", notes: props.items }]
    : groupNotesByUpdatedAt(props.items, referenceDate.value),
);

onMounted(() => {
  now.value = new Date().toISOString();

  useEventListener(document, "visibilitychange", () => {
    if (document.visibilityState === "visible") {
      now.value = new Date().toISOString();
    }
  });
});

function itemLocation(item: WorkspaceItem) {
  const category =
    mode.value === "chats"
      ? (item.categoryId ?? "uncategorized")
      : filter.value;

  return location(`/${mode.value}/${item.id}`, category);
}

function itemTitle(item: WorkspaceItem) {
  return item.title || untitledLabel.value;
}

function itemCategory(item: WorkspaceItem) {
  if (!item.categoryId) return "Uncategorized";

  return (
    categories.value?.items.find((category) => category.id === item.categoryId)
      ?.name ?? "Category"
  );
}

function clearSearch() {
  current.value.search = "";
  searchInput.value?.inputRef?.focus();
}

async function toggleList() {
  listCollapsed.value = !listCollapsed.value;
  await nextTick();

  const button = (listCollapsed.value ? showListButton : hideListButton).value;
  const element = button?.$el;

  if (element instanceof HTMLButtonElement) {
    element.focus({ preventScroll: true });
  }
}

function date(value: string) {
  const updatedAt = new Date(value);
  const oneYearAgo = new Date(referenceDate.value);
  oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);

  return updatedAt.toLocaleDateString(undefined, {
    year: updatedAt < oneYearAgo ? "numeric" : undefined,
    month: "short",
    day: "numeric",
  });
}
</script>

<template>
  <section
    class="workspace-list"
    :class="{ 'list-hidden': listCollapsed || editing, 'has-content': hasContent }"
    aria-label="Content list"
  >
    <div class="list-controls">
      <div class="list-heading">
        <div class="list-heading-title">
          <h1
            class="min-w-0 flex-1 line-clamp-2 text-xl font-semibold wrap-anywhere"
            :title="heading"
          >
            {{ heading }}
          </h1>
          <UTooltip text="Hide list" ignore-non-keyboard-focus>
            <UButton
              ref="hideListButton"
              type="button"
              icon="i-lucide-panel-left-close"
              color="neutral"
              variant="ghost"
              size="sm"
              class="group list-toggle size-8 shrink-0"
              :ui="{
                leadingIcon:
                  'size-5 text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
              }"
              aria-label="Hide list"
              @click="toggleList"
            />
          </UTooltip>
        </div>
        <div class="list-heading-actions">
          <span v-if="!loading" class="shrink-0 text-xs text-dimmed">
            {{ itemCountLabel }}
          </span>
          <UButton
            :to="createLocation(filter)"
            color="neutral"
            variant="outline"
            icon="i-lucide-plus"
            size="sm"
            class="ms-auto shrink-0 font-bold"
          >
            {{ mode === "notes" ? "New note" : "New Chat" }}
          </UButton>
        </div>
      </div>
      <UInput
        ref="searchInput"
        v-model="current.search"
        :maxlength="INPUT_LIMITS.search"
        :placeholder="searchPlaceholder"
        :aria-label="searchAriaLabel"
        class="w-full"
        :ui="{ base: 'max-md:min-h-11', trailing: 'pe-1' }"
      >
        <template v-if="current.search.length" #trailing>
          <UButton
            type="button"
            color="neutral"
            variant="link"
            size="sm"
            icon="i-lucide-circle-x"
            aria-label="Clear search"
            @click="clearSearch"
          />
        </template>
      </UInput>
      <p class="mt-3 text-xs text-dimmed" aria-live="polite">
        {{ listDescription }}
      </p>
    </div>
    <div :key="mode" class="list-scroll" :aria-busy="loading">
      <ContentLoading v-if="loading" class="flex-none px-0" />
      <UAlert
        v-else-if="failed"
        color="error"
        title="Could not load your content"
      >
        <template #description>
          <UButton color="neutral" variant="link" @click="emit('retry')">
            Try again
          </UButton>
        </template>
      </UAlert>
      <p v-else-if="!items.length" class="py-5 text-sm text-dimmed">
        {{ emptyMessage }}
      </p>
      <ClientOnly v-else>
        <section v-for="group in groups" :key="group.label" class="mb-4">
          <h2 class="mb-2 text-xs font-medium">{{ group.label }}</h2>
          <ul class="space-y-2">
            <li v-for="item in group.notes" :key="item.id">
              <NuxtLink
                :to="itemLocation(item)"
                class="content-list-item"
                :class="{ active: route.params.id === item.id }"
                :aria-current="route.params.id === item.id ? 'page' : undefined"
              >
                <h3 class="line-clamp-2 text-sm font-medium">
                  <TypewriterText
                    v-if="mode === 'chats'"
                    :text="itemTitle(item)"
                  />
                  <template v-else>{{ itemTitle(item) }}</template>
                </h3>
                <p
                  v-if="item.preview"
                  class="mt-1 line-clamp-2 text-xs wrap-break-word text-dimmed"
                >
                  {{ item.preview }}
                </p>
                <p class="mt-2 flex items-center gap-1 text-xs text-dimmed">
                  <span class="min-w-0 truncate">{{ itemCategory(item) }}</span>
                  <span aria-hidden="true">·</span>
                  <span class="shrink-0">
                    {{ date(item.updatedAt) }}
                  </span>
                </p>
              </NuxtLink>
            </li>
          </ul>
        </section>
        <template #fallback>
          <ContentLoading class="flex-none px-0" />
        </template>
      </ClientOnly>
    </div>
  </section>
  <div v-if="listCollapsed && !editing" class="workspace-list-rail">
    <UTooltip
      text="Show list"
      :content="{ side: 'right' }"
      ignore-non-keyboard-focus
    >
      <UButton
        ref="showListButton"
        type="button"
        icon="i-lucide-panel-left-open"
        color="neutral"
        variant="ghost"
        size="sm"
        class="group size-8 shrink-0"
        :ui="{
          leadingIcon:
            'size-5 text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
        }"
        aria-label="Show list"
        @click="toggleList"
      />
    </UTooltip>
  </div>
</template>

<style scoped>
.workspace-list {
  display: flex;
  flex-direction: column;
  flex: 0 0 340px;
  min-height: 0;
  min-width: 0;
  border-right: 1px solid var(--ui-border);
}
.workspace-list-rail {
  display: flex;
  flex: 0 0 40px;
  flex-direction: column;
  align-items: center;
  padding: 16px 4px;
  box-shadow: inset -1px 0 var(--ui-border);
}
.list-controls {
  padding: 16px 16px 8px;
}
.list-heading {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 8px;
}
.list-heading-title {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-height: 32px;
}
.list-heading-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
}
.list-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 16px 16px;
}
.content-list-item {
  display: block;
  min-height: 88px;
  padding: 14px;
  border: 1px solid var(--ui-border);
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.content-list-item:hover,
.content-list-item.active {
  background: var(--ui-bg-elevated);
}
.content-list-item.active h3 {
  color: var(--ui-primary);
}
@media (width > 767px) {
  .workspace-list.list-hidden {
    display: none;
  }
}
@media (min-width: 768px) and (max-width: 959px) {
  .workspace-list {
    flex-basis: 280px;
  }
}
@media (max-width: 767px) {
  .list-toggle,
  .workspace-list-rail,
  .workspace-list.has-content {
    display: none;
  }
  .workspace-list {
    flex: 1;
    border: 0;
  }
  .list-controls :deep(button),
  .list-controls :deep(a) {
    min-height: 44px;
  }
}
.content-list-item:focus-visible {
  outline: 2px solid var(--ui-primary);
  outline-offset: -2px;
}
</style>
