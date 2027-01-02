<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";
import { assertNavigationSucceeded } from "~/utils/navigation";
import { workspaceListNavigationKey } from "~/utils/workspace-list-navigation";

const route = useRoute();

const {
  state,
  mode,
  filter,
  categoryId,
  selectedCategoryName,
  location,
  createLocation,
} = useWorkspace();

const workspaceRoot = useTemplateRef("workspaceRoot");

useWorkspaceViewport(workspaceRoot);

const drawer = ref(false);
const sidebar = ref(true);
const desktop = useMediaQuery("(min-width: 1280px)");
const sidebarId = useId();
const sidebarWidth = ref(288);
const listCollapsed = ref(false);

provide(workspaceListNavigationKey, {
  listId: useId(),
  collapsed: listCollapsed,
  backTo: computed(() => location(`/${mode.value}`)),
});

watch(desktop, (matches) => {
  if (matches) drawer.value = false;
});

const sidebarToggleIcon = computed(() =>
  sidebar.value ? "i-lucide-panel-left-close" : "i-lucide-panel-left-open",
);

const {
  data: categories,
  error: categoriesError,
  status: categoriesStatus,
  refresh: refreshCategories,
} = useFetch("/api/categories", {
  key: "workspace-categories",
});

const {
  items,
  error: listError,
  refresh: refreshList,
  listLoading,
  hasMore,
  loadingMore,
  loadMoreFailed,
  loadMore,
} = useWorkspaceList(
  mode,
  filter,
  computed(() => state.value.search),
);

const heading = computed(() => {
  if (filter.value === "all") {
    return mode.value === "notes" ? "All notes" : "All chats";
  }

  if (filter.value === "uncategorized") return "Uncategorized";

  return selectedCategoryName.value ?? "Category";
});

const isContent = computed(
  () => Boolean(route.params.id) || route.path.endsWith("/new"),
);

const isEditor = computed(
  () => route.path === "/notes/new" || state.value.editor.active,
);

const selectedCategoryMissing = computed(() =>
  Boolean(
    categoriesStatus.value === "success" &&
    categories.value &&
    categoryId.value &&
    !categories.value.items.some((item) => item.id === categoryId.value),
  ),
);

onMounted(() => {
  watch(
    [selectedCategoryMissing, isEditor],
    async () => {
      // Defer automatic navigation until editing ends, preserving the draft.
      if (!selectedCategoryMissing.value || isEditor.value) return;

      await navigateTo(
        {
          path: route.path,
          query: { ...route.query, category: "uncategorized" },
          hash: route.hash,
        },
        { replace: true },
      );
    },
    { immediate: true },
  );
});

const categoryDialog = ref(false);

const categoryOperation = ref<"create" | "rename" | "delete">("create");

const categoryTargetId = ref("");

const categoryName = ref("");

watch(
  () => route.fullPath,
  () => {
    state.value.filter = filter.value;

    drawer.value = false;
    listCollapsed.value = false;
  },
  { immediate: true },
);

async function go(path: string, category = filter.value) {
  await navigateTo(location(path, category));
  // A cancelled navigation leaves the drawer and controlled Tabs unchanged.
  if (route.path === path && filter.value === category) drawer.value = false;
}

async function editCategory(
  action: "create" | "rename" | "delete",
  id = "",
  name = "",
) {
  if (state.value.editor.busy) return;

  if (state.value.editor.dirty) {
    await navigateTo(location("/notes"));
    if (route.path !== "/notes") return;
  }

  categoryOperation.value = action;
  categoryTargetId.value = id;
  categoryName.value = name;
  categoryDialog.value = true;
}

const categoryNavigation = computed(() => ({
  data: categories.value,
  loading: categoriesStatus.value === "pending",
  failed: !!categoriesError.value,
  onSelect: (category: string) => go(`/${mode.value}`, category),
  onSwitch: (nextMode: string) => go(`/${nextMode}`),
  onCreate: () => editCategory("create"),
  onRename: (id: string, name: string) => editCategory("rename", id, name),
  onDelete: (id: string, name: string) => editCategory("delete", id, name),
  onRetry: () => refreshCategories(),
}));

async function categorySaved(deletedCategoryId?: string) {
  if (deletedCategoryId && filter.value === deletedCategoryId) {
    assertNavigationSucceeded(
      await navigateTo(location(route.path, "uncategorized"), {
        replace: true,
      }),
    );
  }

  await refreshNuxtData();

  if (listError.value || categoriesError.value) {
    throw new Error("Could not refresh the workspace");
  }
}
</script>

<template>
  <div ref="workspaceRoot" class="workspace-root">
    <header class="workspace-header">
      <div class="workspace-header-side gap-2 sm:gap-4">
        <UButton
          icon="i-lucide-panel-left-open"
          color="neutral"
          variant="ghost"
          class="group workspace-menu"
          :ui="{
            leadingIcon:
              'text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
          }"
          aria-label="Toggle categories"
          :aria-expanded="drawer"
          @click="drawer = true"
        />
        <UTooltip text="Toggle categories">
          <UButton
            :icon="sidebarToggleIcon"
            color="neutral"
            variant="ghost"
            class="group desktop-menu"
            :ui="{
              leadingIcon:
                'text-dimmed/80 transition-colors group-hover:text-default group-focus-visible:text-default',
            }"
            aria-label="Toggle categories"
            :aria-expanded="sidebar"
            @click="sidebar = !sidebar"
          />
        </UTooltip>
        <UButton :to="createLocation()" icon="i-lucide-plus" class="font-bold">
          {{ mode === "notes" ? "New note" : "New Chat" }}
        </UButton>
      </div>
      <AppBrand class="workspace-brand" />
      <div class="workspace-header-side justify-end">
        <ProfileMenu />
      </div>
    </header>
    <div class="workspace-body" :class="{ 'has-content': isContent }">
      <aside
        v-show="sidebar"
        :id="sidebarId"
        class="desktop-categories"
        :style="{ width: `${sidebarWidth}px` }"
      >
        <CategoryNavigation v-bind="categoryNavigation" />
        <WorkspaceResizeHandle
          v-model="sidebarWidth"
          label="Resize categories"
          :controls="sidebarId"
          :min="192"
          :max="400"
        />
      </aside>
      <WorkspaceList
        :items="items"
        :heading="heading"
        :loading="listLoading"
        :failed="!!listError"
        :has-more="hasMore"
        :loading-more="loadingMore"
        :load-more-failed="loadMoreFailed"
        :collapsed="isEditor || listCollapsed"
        :has-content="isContent"
        @retry="refreshList()"
        @load-more="loadMore"
      />
      <main class="workspace-content">
        <slot />
      </main>
    </div>
    <USlideover
      v-model:open="drawer"
      side="left"
      title="Navigation"
      description="Choose a category or workspace"
      :ui="{
        content: 'category-drawer',
        body: 'p-0 sm:p-0 min-h-0 flex flex-col',
        header: 'min-h-14',
        close: 'min-h-11 min-w-11',
      }"
    >
      <template #body>
        <CategoryNavigation drawer v-bind="categoryNavigation" />
      </template>
    </USlideover>
    <WorkspaceCategoryDialog
      v-model:open="categoryDialog"
      :operation="categoryOperation"
      :category-id="categoryTargetId"
      :name="categoryName"
      :on-saved="categorySaved"
    />
  </div>
</template>

<style scoped>
.workspace-root {
  position: fixed;
  inset: 0 0 auto;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.workspace-header {
  height: 64px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 0 16px;
  background: var(--ui-bg-muted);
  border-bottom: 1px solid var(--ui-border);
}
.workspace-header-side {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}
.workspace-body {
  display: flex;
  flex: 1;
  min-height: 0;
}
.desktop-categories {
  position: relative;
  flex: none;
  min-width: 0;
  min-height: 0;
  box-shadow: inset -1px 0 var(--ui-border);
  background: var(--ui-bg-muted);
}
.workspace-content {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
/* Slideover content is teleported outside the layout DOM. */
:global(.category-drawer) {
  top: 64px;
  height: calc(100dvh - 64px);
  width: min(320px, calc(100vw - 44px));
  background: var(--ui-bg-muted);
}
.workspace-menu {
  display: none;
}
@media (width < 1280px) {
  .desktop-categories,
  .desktop-menu {
    display: none !important;
  }
  .workspace-menu {
    display: inline-flex;
  }
}
@media (width < 768px) {
  .workspace-content {
    display: none;
  }
  .has-content .workspace-content {
    display: flex;
  }
  .workspace-header :deep(button),
  .workspace-header :deep(a) {
    min-height: 44px;
  }
  .workspace-menu {
    min-width: 44px;
  }
}
@media (max-width: 639px) {
  .workspace-header .workspace-brand {
    display: none;
  }
  .workspace-header {
    padding-inline: 12px;
  }
  .workspace-header-side:first-child {
    flex: auto;
  }
}
</style>
