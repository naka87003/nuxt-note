import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { h, ref } from "vue";
import {
  clearNuxtState,
  useNuxtApp,
  useRouter,
  useState,
  useUserSession,
} from "#imports";
import Workspace from "~/layouts/workspace.vue";
import CategoryNavigation from "~/components/CategoryNavigation.vue";
import WorkspaceCategoryDialog from "~/components/WorkspaceCategoryDialog.vue";
import WorkspaceContentHeader from "~/components/WorkspaceContentHeader.vue";
import type { useWorkspace } from "~/composables/useWorkspace";
import type {
  CategoriesResponse,
  WorkspaceListPage,
} from "#shared/types/workspace";

const { fetchWorkspace, refreshWorkspace, fetchPage } = vi.hoisted(() => ({
  fetchWorkspace: vi.fn(),
  refreshWorkspace: vi.fn(),
  fetchPage: vi.fn(),
}));

mockNuxtImport("useFetch", () => fetchWorkspace);
mockNuxtImport("refreshNuxtData", () => refreshWorkspace);
mockNuxtImport(
  "useRequestFetch",
  () => () => (url: string, options: unknown) => {
    // The auth plugin also uses this composable during Nuxt startup.
    if (url === "/api/_auth/session") return Promise.resolve(null);

    return fetchPage(url, options);
  },
);

afterEach(() => {
  document.getElementById("content")?.remove();
});

beforeEach(() => {
  clearNuxtState();
  fetchWorkspace.mockReset();
  fetchPage.mockReset();
  refreshWorkspace.mockReset().mockResolvedValue(undefined);
  useUserSession().session.value = {
    id: "test-session",
    user: {
      id: "owner",
      githubLogin: "fixture",
      name: "Fixture",
      avatarUrl: "",
    },
  };
});

async function mountWorkspace(
  route = "/notes?category=work",
  initialListStatus = "success",
  nextOffset: number | null = null,
  withContentHeader = false,
) {
  const categories = ref<CategoriesResponse>({
    items: [{ id: "work", name: "Work", _count: { notes: 1, chats: 0 } }],
    totals: { notes: 1, chats: 0 },
    uncategorized: { notes: 0, chats: 0 },
  });

  const categoriesStatus = ref("success");
  const categoriesError = ref<Error | null>(null);

  const firstPage = ref<WorkspaceListPage>({
    items: [
      {
        id: "note-1",
        title: "Example",
        preview: "Body",
        categoryId: "work",
        updatedAt: new Date().toISOString(),
      },
    ],
    nextOffset,
  });

  const listStatus = ref(initialListStatus);
  const listError = ref<Error | null>(null);

  const categoriesRequest = {
    data: categories,
    status: categoriesStatus,
    error: categoriesError,
    refresh: vi.fn(),
  };

  const listRequest = {
    data: firstPage,
    status: listStatus,
    error: listError,
    refresh: vi.fn(),
  };

  const initialListRequest = Promise.withResolvers<typeof listRequest>();
  if (initialListStatus !== "pending") initialListRequest.resolve(listRequest);

  fetchWorkspace
    .mockReturnValueOnce(
      Object.assign(Promise.resolve(categoriesRequest), categoriesRequest),
    )
    .mockReturnValueOnce(
      Object.assign(initialListRequest.promise, listRequest),
    );

  const wrapper = await mountSuspended(Workspace, {
    route,
    slots: withContentHeader
      ? {
          default: () =>
            h(WorkspaceContentHeader, {
              categoryName: "Work",
              actions: [],
              actionsLabel: "Note actions",
            }),
        }
      : undefined,
    global: {
      stubs: {
        AppBrand: true,
        ProfileMenu: true,
        CategoryNavigation: true,
        UModal: true,
        USlideover: true,
        UTooltip: { template: "<span><slot /></span>" },
        TypewriterText: {
          props: ["text"],
          template: "<span>{{ text }}</span>",
        },
      },
    },
  });

  return {
    wrapper,
    categories,
    categoriesStatus,
    categoriesError,
    refreshCategories: categoriesRequest.refresh,
    firstPage,
    listStatus,
    listError,
    refreshList: listRequest.refresh,
    completeInitialListRequest() {
      listStatus.value = "success";
      initialListRequest.resolve(listRequest);
    },
  };
}

it("shows loading until the first list request succeeds", async () => {
  const { wrapper, completeInitialListRequest } = await mountWorkspace(
    "/notes",
    "pending",
  );

  expect(wrapper.find('[role="status"]').exists()).toBe(true);
  expect(wrapper.find(".content-list-item").exists()).toBe(false);

  completeInitialListRequest();
  await flushPromises();
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
  expect(wrapper.find(".content-list-item").exists()).toBe(true);
});

it("does not refresh the list or categories when returning to the tab", async () => {
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");

  try {
    const { refreshCategories, refreshList } = await mountWorkspace();

    document.dispatchEvent(new Event("visibilitychange"));

    expect(refreshList).not.toHaveBeenCalled();
    expect(refreshCategories).not.toHaveBeenCalled();
  } finally {
    visibility.mockRestore();
  }
});

it("keeps list nodes and scroll position during refreshes of the same query", async () => {
  const { wrapper, firstPage, listStatus } = await mountWorkspace("/chats");
  const list = wrapper.get(".list-scroll").element;
  const link = wrapper.get(".content-list-item").element;
  list.scrollTop = 180;

  listStatus.value = "pending";
  await flushPromises();
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
  expect(wrapper.get(".content-list-item").element).toBe(link);
  expect(list.scrollTop).toBe(180);

  firstPage.value = {
    items: [{ ...firstPage.value.items[0]!, title: "Updated title" }],
    nextOffset: null,
  };
  listStatus.value = "success";
  await flushPromises();
  expect(wrapper.get(".content-list-item").element).toBe(link);
  expect(wrapper.text()).toContain("Updated title");
  expect(list.scrollTop).toBe(180);
});

it("keeps a generated title when a list response arrives without a title", async () => {
  const { wrapper, firstPage, listStatus } = await mountWorkspace("/chats");

  const item = {
    ...firstPage.value.items[0]!,
    id: "generated-title-chat",
    title: null,
  };

  firstPage.value = { items: [item], nextOffset: null };
  await flushPromises();
  expect(wrapper.get(".content-list-item h3").text()).toBe("Untitled chat");

  listStatus.value = "pending";
  useNuxtApp().$generatedChatTitles.set(item.id, "Generated title");
  await flushPromises();
  expect(wrapper.get(".content-list-item h3").text()).toBe("Generated title");

  firstPage.value = { items: [{ ...item }], nextOffset: null };
  listStatus.value = "success";
  await flushPromises();
  expect(wrapper.get(".content-list-item h3").text()).toBe("Generated title");

  firstPage.value = {
    items: [{ ...item, title: "Title from the server" }],
    nextOffset: null,
  };
  await flushPromises();
  expect(wrapper.get(".content-list-item h3").text()).toBe(
    "Title from the server",
  );
});

it("resets appended items, pagination, and scroll after a mutation refresh", async () => {
  const { wrapper, firstPage, listStatus } = await mountWorkspace(
    "/notes?category=work",
    "success",
    20,
  );

  const item = firstPage.value.items[0]!;
  fetchPage
    .mockResolvedValueOnce({
      items: [{ ...item, id: "note-21", title: "Older note" }],
      nextOffset: 40,
    })
    .mockResolvedValueOnce({ items: [], nextOffset: null });

  await wrapper.get(".list-scroll button").trigger("click");
  await flushPromises();
  expect(wrapper.text()).toContain("Older note");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  const list = wrapper.get(".list-scroll").element;
  list.scrollTop = 180;

  listStatus.value = "pending";
  await flushPromises();
  expect(wrapper.text()).toContain("Older note");
  expect(list.scrollTop).toBe(180);

  firstPage.value = {
    items: [{ ...item, title: "Refreshed note" }],
    nextOffset: 20,
  };
  listStatus.value = "success";
  workspace.value.listScrollReset++;
  await flushPromises();
  expect(wrapper.text()).toContain("Refreshed note");
  expect(wrapper.text()).not.toContain("Older note");
  expect(list.scrollTop).toBe(0);

  await wrapper.get(".list-scroll button").trigger("click");
  await flushPromises();
  expect(fetchPage).toHaveBeenCalledTimes(2);
  expect(fetchPage).toHaveBeenLastCalledWith(
    "/api/notes",
    expect.objectContaining({
      query: { category: "work", q: "", offset: 20 },
    }),
  );
});

it("automatically loads near the end, allows retry, and appends the last page once", async () => {
  let onIntersection: IntersectionObserverCallback | undefined;
  class TestIntersectionObserver {
    constructor(
      callback: IntersectionObserverCallback,
      options?: IntersectionObserverInit,
    ) {
      if (
        options?.root instanceof HTMLElement &&
        options.root.matches(".list-scroll")
      ) {
        onIntersection = callback;
      }
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  vi.stubGlobal("IntersectionObserver", TestIntersectionObserver);

  const { wrapper, firstPage } = await mountWorkspace(
    "/notes?category=work",
    "success",
    20,
  );

  const firstItem = firstPage.value.items[0]!;
  fetchPage.mockRejectedValueOnce(new Error("Offline")).mockResolvedValueOnce({
    items: [firstItem, { ...firstItem, id: "note-21", title: "Older note" }],
    nextOffset: null,
  });
  Object.defineProperty(wrapper.get(".list-scroll").element, "clientHeight", {
    value: 400,
  });

  const intersect = onIntersection!;
  intersect(
    [{ isIntersecting: true } as IntersectionObserverEntry],
    {} as IntersectionObserver,
  );
  await flushPromises();

  expect(wrapper.findAll(".content-list-item")).toHaveLength(1);
  expect(wrapper.text()).toContain("Could not load more notes.");
  await wrapper.get(".list-scroll button").trigger("click");
  await flushPromises();

  expect(fetchPage).toHaveBeenCalledTimes(2);
  expect(fetchPage).toHaveBeenLastCalledWith(
    "/api/notes",
    expect.objectContaining({
      query: { category: "work", q: "", offset: 20 },
    }),
  );
  expect(wrapper.findAll(".content-list-item")).toHaveLength(2);
  expect(wrapper.text()).toContain("Older note");
  expect(wrapper.find(".list-scroll button").exists()).toBe(false);
});

it("discards an in-flight page when the category changes", async () => {
  const { wrapper, firstPage, listStatus } = await mountWorkspace(
    "/notes?category=work",
    "success",
    20,
  );

  const pendingPage = Promise.withResolvers<WorkspaceListPage>();
  fetchPage.mockReturnValue(pendingPage.promise);
  await wrapper.get(".list-scroll button").trigger("click");
  const signal = fetchPage.mock.calls[0]![1].signal;

  await useRouter().push("/notes?category=all");
  await flushPromises();
  expect(signal.aborted).toBe(true);

  listStatus.value = "pending";
  await flushPromises();

  const item = firstPage.value.items[0]!;
  firstPage.value = { items: [item], nextOffset: null };
  listStatus.value = "success";
  pendingPage.resolve({
    items: [{ ...item, id: "old-page", title: "Old page" }],
    nextOffset: null,
  });
  await flushPromises();

  expect(wrapper.findAll(".content-list-item")).toHaveLength(1);
  expect(wrapper.text()).not.toContain("Old page");
});

it("resizes the category sidebar and resets its width on remount", async () => {
  const { wrapper } = await mountWorkspace();
  const sidebar = wrapper.get<HTMLElement>(".desktop-categories");
  const handle = sidebar.get<HTMLElement>('[role="separator"]');
  expect(sidebar.element.style.width).toBe("288px");
  expect(handle.attributes("aria-valuenow")).toBe("288");

  const capture = vi.fn();
  handle.element.setPointerCapture = capture;
  await handle.trigger("pointerdown", {
    button: 0,
    pointerId: 1,
    clientX: 288,
  });
  expect(capture).toHaveBeenCalledWith(1);
  await handle.trigger("pointermove", { pointerId: 1, clientX: 500 });
  expect(sidebar.element.style.width).toBe("400px");

  await handle.trigger("lostpointercapture", { pointerId: 1 });

  await handle.trigger("keydown", { key: "ArrowLeft" });
  expect(handle.attributes("aria-valuenow")).toBe("384");
  wrapper.unmount();

  const reopened = await mountWorkspace();
  expect(
    reopened.wrapper
      .get('[aria-label="Resize categories"]')
      .attributes("aria-valuenow"),
  ).toBe("288");
});

it("resizes the content list independently of the category sidebar", async () => {
  const { wrapper } = await mountWorkspace();
  const list = wrapper.get<HTMLElement>(".workspace-list");
  const handle = list.get('[aria-label="Resize content list"]');
  expect(handle.attributes("aria-controls")).toBe(list.attributes("id"));
  expect(handle.attributes("aria-valuenow")).toBe("340");

  await handle.trigger("keydown", { key: "End" });
  expect(list.element.style.getPropertyValue("--workspace-list-width")).toBe(
    "440px",
  );
  expect(handle.attributes("aria-valuenow")).toBe("440");
  expect(
    wrapper.get<HTMLElement>(".desktop-categories").element.style.width,
  ).toBe("288px");
});

it("restores the resized list and scroll position after hiding it", async () => {
  const { wrapper } = await mountWorkspace(
    "/notes/note-1?category=work",
    "success",
    null,
    true,
  );

  const list = wrapper.get<HTMLElement>(".workspace-list");
  const scroll = list.get(".list-scroll").element;
  const toggle = wrapper.get('[aria-label="Hide list"]');
  expect(toggle.attributes("aria-controls")).toBe(list.attributes("id"));
  expect(toggle.attributes("aria-expanded")).toBe("true");
  expect(wrapper.get('[aria-label="Back to list"]').attributes("href")).toBe(
    "/notes?category=work",
  );

  await list.get('[role="separator"]').trigger("keydown", { key: "End" });
  scroll.scrollTop = 180;
  await toggle.trigger("click");
  expect(list.classes()).toContain("list-hidden");
  expect(toggle.attributes("aria-expanded")).toBe("false");
  scroll.scrollTop = 0;

  await wrapper.get('[aria-label="Show list"]').trigger("click");
  await flushPromises();
  expect(list.classes()).not.toContain("list-hidden");
  expect(toggle.attributes("aria-expanded")).toBe("true");
  expect(list.element.style.getPropertyValue("--workspace-list-width")).toBe(
    "440px",
  );
  expect(scroll.scrollTop).toBe(180);
});

it("starts each mode's list at the top", async () => {
  const { wrapper } = await mountWorkspace();
  wrapper.get(".list-scroll").element.scrollTop = 180;

  await useRouter().push("/chats?category=work");
  await flushPromises();
  expect(wrapper.get(".workspace-list").classes()).not.toContain("list-hidden");
  const chatList = wrapper.get(".list-scroll").element;
  expect(chatList.scrollTop).toBe(0);
  chatList.scrollTop = 320;

  await useRouter().push("/notes?category=work");
  await flushPromises();
  expect(wrapper.get(".workspace-list").classes()).not.toContain("list-hidden");
  expect(wrapper.get(".list-scroll").element.scrollTop).toBe(0);
});

it("hides the list while editing a note and restores it afterward", async () => {
  const { wrapper } = await mountWorkspace();
  await useRouter().push("/notes/new?category=work");
  await flushPromises();
  expect(wrapper.get(".workspace-list").classes()).toEqual(
    expect.arrayContaining(["has-content", "list-hidden"]),
  );

  await useRouter().push("/notes?category=work");
  await flushPromises();
  expect(wrapper.get(".workspace-list").classes()).not.toContain("list-hidden");
});

it("clears the current item when returning to the notes list", async () => {
  const { wrapper } = await mountWorkspace("/notes/note-1?category=work");
  expect(wrapper.get(".content-list-item").attributes("aria-current")).toBe(
    "page",
  );

  await useRouter().push("/notes?category=work");
  await flushPromises();
  const item = wrapper.get(".content-list-item");
  expect(item.classes()).not.toContain("active");
  expect(item.attributes("aria-current")).toBeUndefined();
});

it.each(["/chats?category=work", "/notes?category=all"])(
  "hides stale items when changing the list context to %s",
  async (destination) => {
    const { wrapper, listStatus } = await mountWorkspace();
    listStatus.value = "pending";
    await useRouter().push(destination);
    await flushPromises();
    expect(wrapper.find('[role="status"]').exists()).toBe(true);
    expect(wrapper.find(".content-list-item").exists()).toBe(false);
  },
);

it("hides stale results while a different search is loading", async () => {
  const { wrapper, listStatus } = await mountWorkspace();
  await wrapper.get("input").setValue("missing");
  listStatus.value = "pending";

  await expect.poll(() => wrapper.find('[role="status"]').exists()).toBe(true);
  expect(wrapper.find(".content-list-item").exists()).toBe(false);
});

it("shares the search input and query between Notes and Chat", async () => {
  const { wrapper } = await mountWorkspace();
  const [endpoint, { query }] = fetchWorkspace.mock.calls[1]!;
  await wrapper.get("input").setValue("Nuxt");

  await useRouter().push("/chats?category=work");
  await flushPromises();
  expect(wrapper.get("input").element.value).toBe("Nuxt");
  expect(endpoint()).toBe("/api/chats");
  expect(query.value).toEqual({ category: "work", q: "Nuxt" });

  await wrapper.get('[aria-label="Clear search"]').trigger("click");
  await useRouter().push("/notes?category=work");
  await flushPromises();
  expect(wrapper.get("input").element.value).toBe("");
  expect(endpoint()).toBe("/api/notes");
  expect(query.value).toEqual({ category: "work", q: "" });
});

it("replaces a deleted category without changing the open note or other query parameters", async () => {
  const content = document.createElement("div");
  content.id = "content";
  document.body.appendChild(content);

  const { categories, wrapper } = await mountWorkspace(
    "/notes/note-1?category=work&extra=keep#content",
  );

  categories.value = { ...categories.value, items: [] };
  await flushPromises();

  await expect
    .poll(() => useRouter().currentRoute.value.query.category)
    .toBe("uncategorized");

  const route = useRouter().currentRoute.value;
  expect(route.path).toBe("/notes/note-1");
  expect(route.query).toEqual({ category: "uncategorized", extra: "keep" });
  expect(route.hash).toBe("#content");
  expect(wrapper.get("h1").text()).toBe("Uncategorized");
});

it("waits for successful category retrieval before replacing a missing category", async () => {
  const { categories, categoriesStatus } = await mountWorkspace();
  categories.value = { ...categories.value, items: [] };
  categoriesStatus.value = "error";
  await flushPromises();
  expect(useRouter().currentRoute.value.query.category).toBe("work");

  categoriesStatus.value = "success";
  await expect
    .poll(() => useRouter().currentRoute.value.query.category)
    .toBe("uncategorized");
});

it("defers replacing a deleted category until editing ends", async () => {
  const { categories } = await mountWorkspace("/notes/note-1?category=work");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  workspace.value.editor = { active: true, dirty: true, busy: false };
  categories.value = { ...categories.value, items: [] };
  await flushPromises();
  expect(useRouter().currentRoute.value.query.category).toBe("work");
  expect(workspace.value.editor.dirty).toBe(true);

  workspace.value.editor = { active: false, dirty: false, busy: false };
  await expect
    .poll(() => useRouter().currentRoute.value.query.category)
    .toBe("uncategorized");
});

it.each([undefined, "other", "work"])(
  "refreshes data and switches the deleted filter after saving (deleted: %s)",
  async (deletedCategoryId) => {
    const { wrapper } = await mountWorkspace("/notes/note-1?category=work");
    wrapper.getComponent(CategoryNavigation).vm.$emit("delete", "work", "Work");
    await flushPromises();
    const dialog = wrapper.getComponent(WorkspaceCategoryDialog);
    expect(dialog.props("open")).toBe(true);
    expect(dialog.props("operation")).toBe("delete");
    expect(dialog.props("categoryId")).toBe("work");
    expect(dialog.props("name")).toBe("Work");

    await dialog.props("onSaved")(deletedCategoryId);
    await flushPromises();
    expect(refreshWorkspace).toHaveBeenCalledExactlyOnceWith();
    expect(useRouter().currentRoute.value.path).toBe("/notes/note-1");
    expect(useRouter().currentRoute.value.query.category).toBe(
      deletedCategoryId === "work" ? "uncategorized" : "work",
    );
  },
);

it("reports a rejected refresh after a category has been saved", async () => {
  const { wrapper } = await mountWorkspace();
  const refreshFailure = new Error("Refresh failed");
  refreshWorkspace.mockRejectedValueOnce(refreshFailure);
  const dialog = wrapper.getComponent(WorkspaceCategoryDialog);
  await expect(dialog.props("onSaved")()).rejects.toBe(refreshFailure);
});

it.each(["listError", "categoriesError"] as const)(
  "reports a failed %s even when refresh resolves",
  async (errorKey) => {
    const result = await mountWorkspace();
    refreshWorkspace.mockImplementationOnce(async () => {
      result[errorKey].value = new Error("Request failed");
    });
    const dialog = result.wrapper.getComponent(WorkspaceCategoryDialog);
    await expect(dialog.props("onSaved")()).rejects.toThrow(
      "Could not refresh the workspace",
    );
  },
);

it("reports cancelled navigation after deletion without changing the selected filter", async () => {
  const { wrapper } = await mountWorkspace("/notes/note-1?category=work");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  const removeGuard = useRouter().beforeEach(
    (to) => to.query.category !== "uncategorized",
  );

  try {
    const dialog = wrapper.getComponent(WorkspaceCategoryDialog);
    await expect(dialog.props("onSaved")("work")).rejects.toBeInstanceOf(Error);
    expect(useRouter().currentRoute.value.query.category).toBe("work");
    expect(workspace.value.filter).toBe("work");
  } finally {
    removeGuard();
  }
});

it("does not open the category dialog while the editor is saving", async () => {
  const { wrapper } = await mountWorkspace("/notes/note-1?category=work");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  workspace.value.editor = { active: true, dirty: true, busy: true };
  wrapper.getComponent(CategoryNavigation).vm.$emit("create");
  await flushPromises();
  expect(wrapper.getComponent(WorkspaceCategoryDialog).props("open")).toBe(
    false,
  );
});

it("does not open the category dialog if leaving an edited note is cancelled", async () => {
  const { wrapper } = await mountWorkspace("/notes/note-1?category=work");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  workspace.value.editor = { active: true, dirty: true, busy: false };
  const removeGuard = useRouter().beforeEach((to) => to.path !== "/notes");

  try {
    wrapper.getComponent(CategoryNavigation).vm.$emit("rename", "work", "Work");
    await flushPromises();
    expect(useRouter().currentRoute.value.path).toBe("/notes/note-1");
    expect(wrapper.getComponent(WorkspaceCategoryDialog).props("open")).toBe(
      false,
    );
    expect(workspace.value.editor.dirty).toBe(true);
  } finally {
    removeGuard();
  }
});
