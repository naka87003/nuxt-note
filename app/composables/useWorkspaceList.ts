import type { Ref } from "vue";
import type { WorkspaceListPage } from "#shared/types/workspace";
import { useWorkspaceListQuery } from "./useWorkspaceListQuery";

export function useWorkspaceList(
  mode: Ref<"notes" | "chats">,
  category: Ref<string>,
  search: Ref<string>,
) {
  const listQuery = useWorkspaceListQuery(mode, category, search);
  const endpoint = () => `/api/${mode.value}`;
  const requestFetch = useRequestFetch();

  const {
    data: firstPage,
    error,
    status: listStatus,
    refresh,
  } = useFetch<WorkspaceListPage>(endpoint, {
    query: listQuery,
    key: "workspace-list",
  });

  const loadedListContext = shallowRef<{
    mode: typeof mode.value;
    query: typeof listQuery.value;
  }>();

  watch(
    listStatus,
    (status) => {
      if (status === "success") {
        loadedListContext.value = { mode: mode.value, query: listQuery.value };
      }
    },
    { immediate: true },
  );

  const listContextChanged = computed(
    () =>
      loadedListContext.value?.mode !== mode.value ||
      loadedListContext.value?.query !== listQuery.value,
  );

  const listLoading = computed(
    () => listStatus.value === "pending" && listContextChanged.value,
  );

  const appendedResults = shallowRef<WorkspaceListPage>();
  const loadMoreFailed = ref(false);
  const nextPageRequest = shallowRef<AbortController>();

  const loadingMore = computed(() => nextPageRequest.value !== undefined);

  const items = computed(() => [
    ...(firstPage.value?.items ?? []),
    ...(appendedResults.value?.items ?? []),
  ]);

  const nextOffset = computed(() => {
    if (listStatus.value !== "success" || listContextChanged.value) return null;

    return (appendedResults.value ?? firstPage.value)?.nextOffset ?? null;
  });

  const hasMore = computed(() => nextOffset.value !== null);

  function cancelNextPage() {
    nextPageRequest.value?.abort();
    nextPageRequest.value = undefined;
  }

  watch(
    [mode, listQuery, firstPage],
    () => {
      cancelNextPage();
      appendedResults.value = undefined;
      loadMoreFailed.value = false;
    },
    { flush: "sync" },
  );

  watch(
    listStatus,
    (status) => {
      if (status === "pending") cancelNextPage();
    },
    { flush: "sync" },
  );

  onScopeDispose(cancelNextPage);

  async function loadMore() {
    const offset = nextOffset.value;
    if (offset === null || nextPageRequest.value) return;

    const request = new AbortController();
    nextPageRequest.value = request;
    loadMoreFailed.value = false;

    try {
      const page = await requestFetch<WorkspaceListPage>(endpoint(), {
        query: { ...listQuery.value, offset },
        signal: request.signal,
      });

      if (nextPageRequest.value !== request) return;

      const loadedIds = new Set(items.value.map(({ id }) => id));
      appendedResults.value = {
        items: [
          ...(appendedResults.value?.items ?? []),
          ...page.items.filter(({ id }) => !loadedIds.has(id)),
        ],
        nextOffset: page.nextOffset,
      };
    } catch {
      if (nextPageRequest.value === request) loadMoreFailed.value = true;
    } finally {
      if (nextPageRequest.value === request) {
        nextPageRequest.value = undefined;
      }
    }
  }

  return {
    items,
    error,
    refresh,
    listLoading,
    hasMore,
    loadingMore,
    loadMoreFailed,
    loadMore,
  };
}
