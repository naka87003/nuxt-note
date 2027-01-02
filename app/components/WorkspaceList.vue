<script setup lang="ts">
import { useIntersectionObserver } from "@vueuse/core";
import { workspaceListNavigationKey } from "~/utils/workspace-list-navigation";
import { INPUT_LIMITS } from "#shared/utils/input-limits";
import { groupNotesByUpdatedAt } from "#shared/utils/note-date-groups";
import type { WorkspaceItem } from "#shared/types/workspace";

const props = defineProps<{
  items: WorkspaceItem[];
  heading: string;
  loading: boolean;
  failed: boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  loadMoreFailed?: boolean;
  collapsed?: boolean;
  hasContent?: boolean;
  referenceDate?: string;
}>();

const emit = defineEmits<{ retry: []; loadMore: [] }>();

const { mode, state, location, filter, categories, createLocation } =
  useWorkspace();

const {
  $activeChatGenerations: activeChatGenerations,
  $displayChatTitle: displayChatTitle,
  $unreadChatIds: unreadChatIds,
} = useNuxtApp();

const route = useRoute();
const listId = inject(workspaceListNavigationKey, null)?.listId ?? useId();
const defaultListWidth = 340;
const listWidth = ref(defaultListWidth);
const searchInput = useTemplateRef("searchInput");
const listScroll = useTemplateRef("listScroll");
const paginationFooter = useTemplateRef("paginationFooter");
const initialDate = new Date().toISOString();
let savedScrollTop = 0;

const referenceDate = computed(
  () => new Date(props.referenceDate ?? initialDate),
);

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
  state.value.search ? `Searching ${props.heading}` : "Grouped by last updated",
);

const emptyMessage = computed(() =>
  state.value.search ? "No results found." : `No ${mode.value} here yet.`,
);

const newItemLabel = computed(() =>
  mode.value === "notes" ? "New note" : "New Chat",
);

const groups = computed(() =>
  state.value.search
    ? [{ label: "Search results", notes: props.items }]
    : groupNotesByUpdatedAt(props.items, referenceDate.value),
);

const loadMoreLabel = computed(() => {
  if (props.loadMoreFailed) return "Try again";

  return props.loadingMore ? "Loading…" : "Load more";
});

watch(
  () => props.collapsed,
  async (collapsed) => {
    if (collapsed) {
      savedScrollTop = listScroll.value?.scrollTop ?? 0;
    } else {
      await nextTick();

      if (!props.collapsed && listScroll.value) {
        listScroll.value.scrollTop = savedScrollTop;
      }
    }
  },
);

function resetScroll() {
  savedScrollTop = 0;
  if (listScroll.value) listScroll.value.scrollTop = 0;
}

watch(
  () => props.loading,
  (loading) => {
    if (loading) resetScroll();
  },
);

watch(
  () => state.value.listScrollReset,
  () => {
    if (!props.failed) resetScroll();
  },
  { flush: "post" },
);

useIntersectionObserver(
  computed(() => {
    if (props.loadingMore || props.loadMoreFailed) return null;

    return paginationFooter.value;
  }),
  ([entry]) => {
    if (entry?.isIntersecting && listScroll.value?.clientHeight) {
      emit("loadMore");
    }
  },
  { root: listScroll, rootMargin: "0px 0px 240px 0px" },
);

function itemLocation(item: WorkspaceItem) {
  return location(`/${mode.value}/${item.id}`);
}

function itemCategory(item: WorkspaceItem) {
  if (!item.categoryId) return "Uncategorized";

  return (
    categories.value?.items.find((category) => category.id === item.categoryId)
      ?.name ?? "Category"
  );
}

function clearSearch() {
  state.value.search = "";
  searchInput.value?.inputRef?.focus();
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
    :id="listId"
    class="workspace-list"
    :class="{
      'list-hidden': collapsed,
      'has-content': hasContent,
    }"
    :style="{
      '--workspace-list-default-width': `${defaultListWidth}px`,
      '--workspace-list-width': `${listWidth}px`,
    }"
    aria-label="Content list"
  >
    <div class="list-controls">
      <div class="list-heading">
        <h1
          class="line-clamp-2 max-w-full text-xl font-semibold wrap-anywhere"
          :title="heading"
        >
          {{ heading }}
        </h1>
        <UButton
          :to="createLocation(filter)"
          color="neutral"
          variant="outline"
          icon="i-lucide-plus"
          size="sm"
          class="ms-auto shrink-0 font-bold"
        >
          {{ newItemLabel }}
        </UButton>
      </div>
      <UInput
        ref="searchInput"
        v-model="state.search"
        :maxlength="INPUT_LIMITS.search"
        :placeholder="searchPlaceholder"
        :aria-label="searchAriaLabel"
        class="w-full"
        :ui="{ base: 'max-md:min-h-11', trailing: 'pe-1' }"
      >
        <template v-if="state.search.length" #trailing>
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
    <div ref="listScroll" :key="mode" class="list-scroll" :aria-busy="loading">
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
                <div class="flex items-start justify-between gap-2">
                  <h3 class="line-clamp-2 min-w-0 text-sm font-medium">
                    <TypewriterText
                      v-if="mode === 'chats'"
                      :text="displayChatTitle(item)"
                    />
                    <template v-else>
                      {{ item.title || "Untitled note" }}
                    </template>
                  </h3>
                  <span
                    v-if="
                      mode === 'chats' && activeChatGenerations.has(item.id)
                    "
                    class="inline-flex h-5 shrink-0 items-center text-muted"
                  >
                    <UIcon
                      name="i-lucide-loader-circle"
                      class="size-4 motion-safe:animate-spin"
                      aria-hidden="true"
                    />
                    <span class="sr-only" role="status">Generating…</span>
                  </span>
                  <span
                    v-else-if="mode === 'chats' && unreadChatIds.has(item.id)"
                    class="inline-flex h-5 w-4 shrink-0 items-center justify-center"
                    title="Unread response"
                  >
                    <span
                      class="size-2 rounded-full bg-primary"
                      aria-hidden="true"
                    />
                    <span class="sr-only" role="status">Unread response</span>
                  </span>
                </div>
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
        <div v-if="hasMore" ref="paginationFooter" class="pb-2 text-center">
          <p v-if="loadMoreFailed" role="status" class="text-sm text-error">
            Could not load more {{ mode }}.
          </p>
          <UButton
            type="button"
            color="neutral"
            variant="ghost"
            :loading="loadingMore"
            @click="emit('loadMore')"
          >
            {{ loadMoreLabel }}
          </UButton>
        </div>
        <template #fallback>
          <ContentLoading class="flex-none px-0" />
        </template>
      </ClientOnly>
    </div>
    <WorkspaceResizeHandle
      v-model="listWidth"
      label="Resize content list"
      :controls="listId"
      :min="260"
      :max="440"
    />
  </section>
</template>

<style scoped>
.workspace-list {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 0 0 var(--workspace-list-default-width);
  min-height: 0;
  min-width: 0;
  border-right: 1px solid var(--ui-border);
}
.list-controls {
  padding: 16px 16px 8px;
}
.list-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-bottom: 8px;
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
@media (width >= 768px) {
  .workspace-list.list-hidden {
    display: none;
  }
}
@media (768px <= width < 960px) {
  .workspace-list {
    flex-basis: 280px;
  }
}
@media (width >= 1280px) {
  .workspace-list {
    flex-basis: var(--workspace-list-width);
  }
}
@media (width < 768px) {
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
