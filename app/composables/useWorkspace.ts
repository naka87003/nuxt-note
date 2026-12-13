import type { CategoriesResponse } from "#shared/types/workspace";

export function useWorkspace() {
  const route = useRoute();

  const state = useState("workspace", () => ({
    filter: "all",
    search: "",
    listScrollReset: 0,
    editor: { active: false, dirty: false, busy: false },
  }));

  const mode = computed(() =>
    route.path.startsWith("/chats") ? "chats" : "notes",
  );

  const filter = computed(() =>
    typeof route.query.category === "string"
      ? route.query.category
      : state.value.filter,
  );

  const categoryId = computed(() =>
    ["all", "uncategorized"].includes(filter.value) ? null : filter.value,
  );

  function location(path: string, category = filter.value) {
    return { path, query: { category } };
  }

  function createLocation(category = "uncategorized") {
    return location(
      `/${mode.value}/new`,
      category === "all" ? "uncategorized" : category,
    );
  }

  const { data: categories } = useNuxtData<CategoriesResponse>(
    "workspace-categories",
  );

  const selectedCategoryName = computed(
    () =>
      categories.value?.items.find((item) => item.id === categoryId.value)
        ?.name,
  );

  function resetListScroll() {
    state.value.listScrollReset++;
  }

  const { $unsavedChanges } = useNuxtApp();

  async function confirmEdits() {
    if (state.value.editor.busy) return false;

    return !state.value.editor.dirty || (await $unsavedChanges.confirm());
  }

  return {
    state,
    mode,
    filter,
    categoryId,
    selectedCategoryName,
    location,
    createLocation,
    resetListScroll,
    confirmEdits,
  };
}
