import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { beforeEach, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, ref } from "vue";
import { createRouter, createMemoryHistory } from "vue-router";
import { clearNuxtState, useError, useState, useUserSession } from "#imports";
import NotePage from "~/pages/notes/[id].vue";
import NewNotePage from "~/pages/notes/new.vue";
import type { useWorkspace } from "~/composables/useWorkspace";

import {
  openWorkspaceActions,
  selectWorkspaceAction,
  workspaceAction,
} from "../helpers/workspace-actions";

const { fetchNote, request, navigate, refreshWorkspace, addToast } = vi.hoisted(
  () => ({
    fetchNote: vi.fn(),
    // Auth initialization runs before beforeEach configures request results.
    request: vi.fn().mockResolvedValue(null),
    navigate: vi.fn(),
    refreshWorkspace: vi.fn(),
    addToast: vi.fn(),
  }),
);

mockNuxtImport("useToast", () => () => ({ add: addToast }));
mockNuxtImport("$fetch", () => request);
mockNuxtImport("navigateTo", () => navigate);
mockNuxtImport("refreshNuxtData", () => refreshWorkspace);
mockNuxtImport("useFetch", () => fetchNote);

beforeEach(() => {
  expect(useError().value).toBeUndefined();
  addToast.mockReset();
  request.mockReset().mockResolvedValue(undefined);
  navigate.mockReset().mockResolvedValue(undefined);
  refreshWorkspace.mockReset().mockResolvedValue(undefined);
  clearNuxtState();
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

it("shows loading before opening a note and keeps its content during background refreshes", async () => {
  const note = {
    id: "note-2",
    title: "Next note",
    markdown: "Body",
    categoryId: null,
    createdAt: "2026-11-13T00:00:00Z",
    updatedAt: "2026-11-13T00:00:00Z",
  };

  const data = ref<typeof note | null>(null);
  const status = ref("pending");
  fetchNote.mockResolvedValue({
    data,
    status,
    error: ref(null),
    refresh: vi.fn(),
  });

  const wrapper = await mountSuspended(NotePage, {
    route: "/notes/note-2",
    global: { stubs: { MarkdownContent: true, UIcon: true } },
  });

  const toolbar = wrapper.get(".workspace-toolbar");
  expect(wrapper.get('[role="status"]').text()).toBe("Loading…");
  expect(toolbar.find('[aria-haspopup="menu"]').exists()).toBe(false);

  data.value = note;
  status.value = "success";
  await flushPromises();
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
  const heading = toolbar.get(".workspace-content-header");
  expect(heading.get("h1").text()).toBe("Next note");
  expect(heading.get("h1 + .workspace-content-meta").text()).toMatch(
    /Uncategorized.*Created.*Updated/s,
  );
  expect(heading.findAll("time")).toHaveLength(2);
  expect(wrapper.get(".note-reader-body").find("h1, time").exists()).toBe(
    false,
  );
  expect(wrapper.get(".workspace-toolbar").element).toBe(toolbar.element);
  expect(heading.get('[aria-haspopup="menu"]').text()).toBe("Next note");

  const article = wrapper.get("article").element;
  status.value = "pending";
  await flushPromises();
  expect(wrapper.find('[role="status"]').exists()).toBe(false);
  expect(wrapper.get("article").element).toBe(article);
  expect(wrapper.text()).toContain("Next note");
});

it.each(["work", null])(
  "opens Ask AI with the saved Note and its category (%s), regardless of the list filter",
  async (categoryId) => {
    fetchNote.mockResolvedValue({
      data: ref({
        id: "note-1",
        title: "My note",
        markdown: "Saved body",
        categoryId,
        createdAt: "2026-11-13T00:00:00Z",
        updatedAt: "2026-11-13T00:00:00Z",
      }),
      error: ref(null),
      status: ref("success"),
      refresh: vi.fn(),
    });

    const wrapper = await mountSuspended(NotePage, {
      route: "/notes/note-1?category=all",
      attachTo: document.body,
      global: { stubs: { MarkdownContent: true, UIcon: true } },
    });

    const menu = await openWorkspaceActions(wrapper);
    const link = workspaceAction(menu, "Ask AI");
    const target = new URL(link.attributes("href")!, "https://example.com");
    expect(target.pathname).toBe("/chats/new");
    expect(target.searchParams.get("note")).toBe("note-1");
    expect(target.searchParams.get("category")).toBe(
      categoryId ?? "uncategorized",
    );
  },
);

const original = {
  id: "note-1",
  title: "Original",
  markdown: "Original body",
  categoryId: null,
  createdAt: "2026-11-13T00:00:00.000Z",
  updatedAt: "2026-11-13T00:00:00.000Z",
};

const changed = {
  ...original,
  title: "Updated title",
  markdown: "Updated body",
  updatedAt: "2026-11-13T00:00:01.000Z",
};

async function deletionPage(route = "/notes/note-1") {
  const data = ref<typeof original | undefined>({ ...original });
  const error = ref<{ statusCode: number } | null>(null);
  const status = ref("success");

  const refresh = vi.fn().mockImplementation(async () => {
    data.value = { ...changed };
    error.value = null;
    status.value = "success";
  });

  fetchNote.mockResolvedValue({ data, error, refresh, status });

  const wrapper = await mountSuspended(NotePage, {
    route,
    attachTo: document.body,
    global: {
      stubs: {
        UIcon: true,
        NoteEditor: {
          name: "NoteEditor",
          emits: ["saved", "cancel"],
          template: "<div />",
        },
        MarkdownContent: {
          props: ["content"],
          template: "<div>{{ content }}</div>",
        },
        UModal: defineComponent({
          props: ["open", "title"],
          template:
            '<section v-if="open" role="dialog"><h2>{{ title }}</h2><slot name="body"/><slot name="footer"/></section>',
        }),
      },
    },
  });

  return { wrapper, data, refresh, error, status };
}

function button(
  wrapper: Awaited<ReturnType<typeof deletionPage>>["wrapper"],
  label: string,
) {
  return wrapper.findAll("button").find((item) => item.text() === label)!;
}

it.each([false, true])(
  "refreshes the saved note on cancel only if editing conflicted (%s)",
  async (conflicted) => {
    const { wrapper, refresh } = await deletionPage();
    await selectWorkspaceAction(wrapper, "Edit");
    wrapper.getComponent({ name: "NoteEditor" }).vm.$emit("cancel", conflicted);
    await flushPromises();

    expect(refresh).toHaveBeenCalledTimes(conflicted ? 1 : 0);
    expect(wrapper.get("article").text()).toContain(
      conflicted ? changed.markdown : original.markdown,
    );
  },
);

it("stops stale deletion, shows the latest content, and requires a new confirmation", async () => {
  const { wrapper, refresh } = await deletionPage();
  await selectWorkspaceAction(wrapper, "Delete");
  request.mockRejectedValueOnce({ statusCode: 409 });
  await button(wrapper, "Delete note").trigger("click");
  await flushPromises();
  expect(request).toHaveBeenCalledExactlyOnceWith("/api/notes/note-1", {
    method: "DELETE",
    retry: 0,
    body: { updatedAt: original.updatedAt },
  });
  expect(refresh).toHaveBeenCalledOnce();
  expect(navigate).not.toHaveBeenCalled();
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  expect(wrapper.get("article").text()).toContain("Updated body");
  expect(wrapper.text()).toContain("was not deleted");
  await selectWorkspaceAction(wrapper, "Delete");
  expect(wrapper.get('[role="dialog"]').text()).toContain("Updated title");
  expect(request).toHaveBeenCalledTimes(1);
  await button(wrapper, "Delete note").trigger("click");
  await flushPromises();
  expect(request.mock.calls[1]![1].body.updatedAt).toBe(changed.updatedAt);
  expect(navigate).toHaveBeenCalledOnce();
});

it("keeps the confirmed deletion version even if background data refreshes", async () => {
  const { wrapper, data } = await deletionPage();
  await selectWorkspaceAction(wrapper, "Delete");
  data.value = { ...changed };
  await flushPromises();
  expect(wrapper.get('[role="dialog"]').text()).toContain("Original");
  request.mockRejectedValueOnce({ statusCode: 409 });
  await button(wrapper, "Delete note").trigger("click");
  await flushPromises();
  expect(request.mock.calls[0]![1].body.updatedAt).toBe(original.updatedAt);
  expect(navigate).not.toHaveBeenCalled();
});

it.each([404, 503])(
  "blocks deletion if the latest content cannot be loaded (%s)",
  async (statusCode) => {
    const { wrapper, refresh, error, data, status } = await deletionPage();
    refresh.mockImplementation(async () => {
      error.value = { statusCode };
      data.value = undefined;
      status.value = "error";
    });
    await selectWorkspaceAction(wrapper, "Delete");
    request.mockRejectedValueOnce({ statusCode: 409 });
    await button(wrapper, "Delete note").trigger("click");
    await flushPromises();
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
    expect(wrapper.find(".workspace-content-header").exists()).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
      statusCode === 404
        ? "no longer available"
        : "Could not load the latest version",
    );
    refresh.mockImplementation(async () => {
      data.value = { ...changed };
      error.value = null;
      status.value = "success";
    });
    await button(wrapper, "Load latest version").trigger("click");
    await flushPromises();
    const menu = await openWorkspaceActions(wrapper);
    expect(
      workspaceAction(menu, "Delete").attributes("data-disabled"),
    ).toBeUndefined();
    expect(request).toHaveBeenCalledTimes(1);
  },
);

it.each([
  "navigation",
  "cancelled navigation",
  "failed navigation result",
  "list refresh",
])("reports deletion success if %s fails afterwards", async (step) => {
  const { wrapper, data } = await deletionPage();

  if (step === "navigation") {
    navigate.mockRejectedValueOnce(new Error("Navigation failed"));
  } else if (step === "cancelled navigation") {
    navigate.mockResolvedValueOnce(false);
  } else if (step === "failed navigation result") {
    navigate.mockResolvedValueOnce(new Error("Navigation failed"));
  } else {
    refreshWorkspace.mockRejectedValueOnce(new Error("List refresh failed"));
  }

  await selectWorkspaceAction(wrapper, "Delete");
  await button(wrapper, "Delete note").trigger("click");
  await flushPromises();
  expect(request).toHaveBeenCalledTimes(1);
  expect(data.value).toBeUndefined();
  expect(wrapper.text()).toContain("Note deleted");
  expect(wrapper.text()).toContain(
    "The note was deleted, but the view could not be refreshed",
  );
  expect(wrapper.text()).not.toContain("Could not delete");
  expect(wrapper.find("article").exists()).toBe(false);
  expect(wrapper.find('[role="dialog"]').exists()).toBe(false);
  expect(wrapper.get("a[href='/notes?category=all']").text()).toBe(
    "Back to notes",
  );
  expect(request).toHaveBeenCalledTimes(1);
});

it.each([
  "navigation",
  "cancelled navigation",
  "failed navigation result",
  "note refresh",
  "list refresh",
])(
  "retains a saved Note and reports success if %s fails afterwards",
  async (step) => {
    const { wrapper, data, refresh, error, status } = await deletionPage();
    const savedNote = { ...changed, title: "Saved title", categoryId: "work" };

    if (step === "navigation") {
      navigate.mockRejectedValueOnce(new Error("Navigation failed"));
    } else if (step === "cancelled navigation") {
      navigate.mockResolvedValueOnce(false);
    } else if (step === "failed navigation result") {
      navigate.mockResolvedValueOnce(new Error("Navigation failed"));
    } else if (step === "note refresh") {
      refresh.mockImplementationOnce(async () => {
        error.value = { statusCode: 503 };
        data.value = undefined;
        status.value = "error";
      });
    } else {
      refreshWorkspace.mockRejectedValueOnce(new Error("List refresh failed"));
    }

    await selectWorkspaceAction(wrapper, "Edit");
    wrapper.getComponent({ name: "NoteEditor" }).vm.$emit("saved", savedNote);
    await flushPromises();
    expect(addToast).toHaveBeenCalledWith(
      expect.objectContaining({ title: "Note saved", color: "warning" }),
    );
    expect(wrapper.findComponent({ name: "NoteEditor" }).exists()).toBe(false);

    if (step === "note refresh") {
      expect(data.value).toEqual(savedNote);
      expect(wrapper.get(".workspace-content-header h1").text()).toBe(
        "Saved title",
      );
    }

    expect(data.value).toBeDefined();
    expect(wrapper.text()).not.toContain("Could not save");
    expect(request).not.toHaveBeenCalled();
  },
);

it.each([
  "navigation",
  "cancelled navigation",
  "failed navigation result",
  "list refresh",
])("offers the saved Note link after creation if %s fails", async (step) => {
  const wrapper = await mountSuspended(NewNotePage, {
    route: "/notes/new?category=work",
    global: {
      stubs: {
        NoteEditor: {
          name: "NoteEditor",
          emits: ["saved"],
          template: "<div />",
        },
      },
    },
  });

  if (step === "navigation") {
    navigate.mockRejectedValueOnce(new Error("Navigation failed"));
  } else if (step === "cancelled navigation") {
    navigate.mockResolvedValueOnce(false);
  } else if (step === "failed navigation result") {
    navigate.mockResolvedValueOnce(new Error("Navigation failed"));
  } else {
    refreshWorkspace.mockRejectedValueOnce(new Error("List refresh failed"));
  }

  wrapper
    .getComponent({ name: "NoteEditor" })
    .vm.$emit("saved", { ...original, categoryId: "work" });
  await flushPromises();
  expect(addToast).toHaveBeenCalledWith(
    expect.objectContaining({
      title: "Note saved",
      actions: [
        {
          label: "Open note",
          to: { path: "/notes/note-1", query: { category: "work" } },
        },
      ],
    }),
  );
  expect(request).not.toHaveBeenCalled();
});

async function duplicatedNavigation() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: "/notes/:id", component: {} }],
  });

  await router.push("/notes/note-1?category=work");

  return router.replace("/notes/note-1?category=work");
}

it("refreshes a saved Note without warning when its category URL is already current", async () => {
  const { wrapper, refresh } = await deletionPage(
    "/notes/note-1?category=work",
  );

  navigate.mockResolvedValueOnce(await duplicatedNavigation());

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  const listRefresh = Promise.withResolvers<undefined>();
  refreshWorkspace.mockReturnValueOnce(listRefresh.promise);

  await selectWorkspaceAction(wrapper, "Edit");
  wrapper
    .getComponent({ name: "NoteEditor" })
    .vm.$emit("saved", { ...changed, categoryId: "work" });
  await flushPromises();
  expect(refresh).toHaveBeenCalledOnce();
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-list");
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-categories");
  expect(workspace.value.listScrollReset).toBe(0);

  listRefresh.resolve(undefined);
  await flushPromises();
  expect(workspace.value.listScrollReset).toBe(1);
  expect(addToast).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it("resets list scroll after refreshing a newly saved Note, even after duplicate navigation", async () => {
  const wrapper = await mountSuspended(NewNotePage, {
    route: "/notes/new?category=work",
    global: {
      stubs: {
        NoteEditor: {
          name: "NoteEditor",
          emits: ["saved"],
          template: "<div />",
        },
      },
    },
  });

  navigate.mockResolvedValueOnce(await duplicatedNavigation());

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  const listRefresh = Promise.withResolvers<undefined>();
  refreshWorkspace.mockReturnValueOnce(listRefresh.promise);

  wrapper
    .getComponent({ name: "NoteEditor" })
    .vm.$emit("saved", { ...original, categoryId: "work" });
  await flushPromises();
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-list");
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-categories");
  expect(workspace.value.listScrollReset).toBe(0);

  listRefresh.resolve(undefined);
  await flushPromises();
  expect(workspace.value.listScrollReset).toBe(1);
  expect(addToast).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

it("does not report a post-deletion view error for duplicate navigation", async () => {
  const { wrapper } = await deletionPage();
  navigate.mockResolvedValueOnce(await duplicatedNavigation());
  await selectWorkspaceAction(wrapper, "Delete");
  await button(wrapper, "Delete note").trigger("click");
  await flushPromises();
  expect(request).toHaveBeenCalledTimes(1);
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-list");
  expect(refreshWorkspace).toHaveBeenCalledWith("workspace-categories");

  const workspace =
    useState<ReturnType<typeof useWorkspace>["state"]["value"]>("workspace");

  expect(workspace.value.listScrollReset).toBe(1);
  expect(wrapper.text()).not.toContain("could not be refreshed");
});
