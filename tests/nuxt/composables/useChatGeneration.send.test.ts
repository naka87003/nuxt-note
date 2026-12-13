import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { mountComposable } from "../helpers/mount-composable";
import { ref } from "vue";
import { beforeEach, expect, it, vi } from "vitest";
import { useNuxtApp, useRouter, useUserSession } from "#imports";
import type { ChatMessage, Conversation } from "#shared/types/chat";
import WorkspaceList from "~/components/WorkspaceList.vue";
import { useChatGeneration } from "~/composables/useChatGeneration";
import { useWorkspace } from "~/composables/useWorkspace";

const refreshNuxtData = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
mockNuxtImport("refreshNuxtData", () => refreshNuxtData);

const save = vi.hoisted(() => vi.fn().mockResolvedValue(null));
mockNuxtImport("$fetch", () => save);
const generate = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  refreshNuxtData.mockResolvedValue(undefined);
  vi.stubGlobal("fetch", generate);
  generate.mockImplementation(
    async () =>
      new Response(
        [
          { type: "start", messageId: "reply" },
          { type: "text", text: "Answer" },
          { type: "done", status: "completed" },
        ]
          .map((data) => `data: ${JSON.stringify(data)}\n\n`)
          .join(""),
      ),
  );
});

async function setup(messages: ChatMessage[] = [], id = "chat") {
  const chat = ref<Conversation>({
    id,
    title: "Title",
    generationId: null,
    messages,
  });

  const refresh = vi.fn().mockResolvedValue(undefined);

  const { result, unmount } = await mountComposable(() => ({
    generation: useChatGeneration(chat, refresh),
    workspace: useWorkspace().state,
  }));

  return { chat, refresh, ...result, unmount };
}

it.each(["completed", "failed"])(
  "updates activity during a stream and clears it on %s",
  async (status) => {
    save.mockResolvedValue(undefined);
    const stream = new TransformStream();
    const writer = stream.writable.getWriter();
    const encoder = new TextEncoder();

    const publish = (data: object) =>
      writer.write(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));

    generate.mockResolvedValueOnce(new Response(stream.readable));
    const { chat, generation, unmount } = await setup([], `stream-${status}`);
    generation.draft.value = "Question";
    const sending = generation.send();
    expect(generation.progressLabel.value).toBe("Saving message…");
    await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(generation.progressLabel.value).toBe("Processing request…");
    await publish({ type: "start", messageId: "reply" });
    await publish({ type: "progress", label: "Searching notes…" });
    await vi.waitFor(() =>
      expect(generation.progressLabel.value).toBe("Searching notes…"),
    );
    expect(generation.showProgressLabel.value).toBe(true);
    expect(chat.value.messages.at(-1)?.content).toBe("");
    await publish({ type: "text", text: "Answer" });
    await vi.waitFor(() => {
      expect(generation.progressLabel.value).toBe("");
      expect(generation.showProgressLabel.value).toBe(false);
      expect(generation.busy.value).toBe(true);
      expect(chat.value.messages.at(-1)?.content).toBe("Answer");
    });
    await publish({ type: "progress", label: "Searching notes…" });
    await vi.waitFor(() => {
      expect(generation.progressLabel.value).toBe("Searching notes…");
      expect(generation.showProgressLabel.value).toBe(true);
    });
    await publish({ type: "text", text: " continued" });
    await vi.waitFor(() => {
      expect(generation.progressLabel.value).toBe("");
      expect(generation.showProgressLabel.value).toBe(false);
    });
    await publish({ type: "done", status });
    await vi.waitFor(() => {
      expect(generation.progressLabel.value).toBe("");
      expect(generation.showProgressLabel.value).toBe(false);
    });
    await writer.close();
    await sending;
    expect(useNuxtApp().$unreadChatIds.has(chat.value.id)).toBe(
      status === "completed",
    );
    unmount();
  },
);

it.each([
  JSON.stringify({ type: "text", text: { invalid: "must not be displayed" } }),
  '{"type":"text","text":"unfinished',
])(
  "reloads saved state and permits retry after invalid response data: %s",
  async (invalidData) => {
    save.mockResolvedValue(undefined);
    generate.mockResolvedValueOnce(
      new Response(
        [
          { type: "start", messageId: "reply" },
          { type: "text", text: "Partial answer" },
        ]
          .map((event) => `data: ${JSON.stringify(event)}\n\n`)
          .join("") +
          `data: ${invalidData}\n\ndata: {"type":"done","status":"completed"}\n\n`,
      ),
    );
    const { chat, refresh, generation, unmount } = await setup();
    refresh.mockImplementation(async () => {
      chat.value.messages.at(-1)!.content = "Saved answer";
      chat.value.messages.at(-1)!.status = "stopped";
      chat.value.generationId = null;
    });
    generation.draft.value = "Question";
    await generation.send();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(chat.value.messages.at(-1)?.content).toBe("Saved answer");
    expect(generation.failure.value).toBe(
      "Invalid response data. Please try again.",
    );
    expect(generation.busy.value).toBe(false);
    expect(generation.canRetry.value).toBe(true);
    unmount();
  },
);

it("shows the question immediately and starts AI after saving without reloading history", async () => {
  const { promise, resolve: saved }: PromiseWithResolvers<void> =
    Promise.withResolvers();

  save.mockReturnValueOnce(promise);
  const { chat, refresh, generation } = await setup();
  generation.draft.value = " Question ";
  const sending = generation.send();
  expect(chat.value.messages[0]?.content).toBe("Question");
  expect(generation.draft.value).toBe("");
  expect(generation.busy.value).toBe(true);
  expect(generation.showProgressLabel.value).toBe(true);
  expect(generate).not.toHaveBeenCalled();
  await generation.send();
  expect(save).toHaveBeenCalledTimes(1);
  generate.mockImplementationOnce(async (_url, options) => {
    expect(refresh).not.toHaveBeenCalled();
    expect(JSON.parse(options.body).messageId).toBe(chat.value.messages[0]?.id);

    return new Response('data: {"type":"done","status":"failed"}\n\n');
  });
  saved();
  await sending;
  expect(generate).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("restores a failed send and reuses its request ID on retry", async () => {
  save.mockRejectedValueOnce(new Error("Lost acknowledgement"));
  const { chat, generation } = await setup();
  generation.draft.value = "Question";
  await generation.send();
  const firstId = save.mock.calls[0]![1].body.messageId;
  expect(chat.value.messages).toEqual([]);
  expect(generation.draft.value).toBe("Question");
  expect(generation.failure.value).toContain("Could not save");
  expect(generation.showProgressLabel.value).toBe(false);
  expect(generate).not.toHaveBeenCalled();
  save.mockResolvedValue(undefined);
  await generation.send();
  expect(save.mock.calls[1]![1].body.messageId).toBe(firstId);
  expect(chat.value.messages.filter((m) => m.role === "user")).toHaveLength(1);
  expect(generation.failure.value).toBe("");
});

it("does not start AI when the user leaves during message persistence", async () => {
  const { promise, resolve: saved }: PromiseWithResolvers<void> =
    Promise.withResolvers();

  save.mockReturnValueOnce(promise);
  const { generation, unmount } = await setup();
  generation.draft.value = "Question";
  const sending = generation.send();
  unmount();
  saved();
  await sending;
  expect(generate).not.toHaveBeenCalled();
});

it("makes the next send available after completion while sidebar updates are pending", async () => {
  vi.mocked(refreshNuxtData).mockReturnValue(new Promise(() => {}));
  save.mockResolvedValue(undefined);
  const { chat, refresh, generation } = await setup();
  generation.draft.value = "Question";
  await generation.send();
  expect(refresh).not.toHaveBeenCalled();
  expect(chat.value.messages.at(-1)?.content).toBe("Answer");
  expect(chat.value.messages.at(-1)?.status).toBe("completed");
  expect(generation.showProgressLabel.value).toBe(false);
  expect(generation.busy.value).toBe(false);
});

it("resets the list once after the saved question appears while the reply is pending", async () => {
  save.mockResolvedValue(undefined);

  const {
    promise: listRefresh,
    resolve: refreshed,
  }: PromiseWithResolvers<void> = Promise.withResolvers();

  refreshNuxtData.mockReturnValueOnce(listRefresh);

  const { promise: response, resolve: respond } =
    Promise.withResolvers<Response>();

  generate.mockReturnValueOnce(response);

  const { generation, workspace, unmount } = await setup();
  const initialReset = workspace.value.listScrollReset;
  generation.draft.value = "Question";
  const sending = generation.send();
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
  expect(refreshNuxtData).toHaveBeenCalledWith("workspace-list");
  expect(workspace.value.listScrollReset).toBe(initialReset);

  refreshed();
  await listRefresh;
  expect(workspace.value.listScrollReset).toBe(initialReset + 1);

  respond(new Response('data: {"type":"done","status":"completed"}\n\n'));
  await sending;
  expect(refreshNuxtData).toHaveBeenCalledWith([
    "workspace-list",
    "workspace-categories",
  ]);
  expect(workspace.value.listScrollReset).toBe(initialReset + 1);
  unmount();
});

it("keeps sending disabled while reloading after generation has failed", async () => {
  save.mockResolvedValue(undefined);

  const { promise: response, resolve: respond } =
    Promise.withResolvers<Response>();

  generate.mockReturnValueOnce(response);
  const { refresh, generation } = await setup();

  const { promise: reload, resolve: reloaded }: PromiseWithResolvers<void> =
    Promise.withResolvers();

  refresh.mockReturnValueOnce(reload);
  generation.draft.value = "Question";
  const sending = generation.send();
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
  expect(generation.showProgressLabel.value).toBe(true);
  respond(new Response("", { status: 503 }));
  await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(generation.busy.value).toBe(true);
  expect(generation.showProgressLabel.value).toBe(false);
  reloaded();
  await sending;
  expect(generation.busy.value).toBe(false);
});

it("permits retry after an interrupted partial response", async () => {
  save.mockResolvedValue(undefined);
  generate.mockResolvedValueOnce(
    new Response(
      [
        { type: "start", messageId: "reply" },
        { type: "text", text: "Partial answer" },
      ]
        .map((data) => `data: ${JSON.stringify(data)}\n\n`)
        .join(""),
    ),
  );
  const { chat, refresh, generation } = await setup();
  refresh.mockImplementation(async () => {
    expect(generation.showProgressLabel.value).toBe(false);
    expect(generation.busy.value).toBe(true);
    chat.value.messages.at(-1)!.status = "stopped";
    chat.value.generationId = null;
  });
  generation.draft.value = "Question";
  await generation.send();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(chat.value.messages.at(-1)?.content).toBe("Partial answer");
  expect(generation.failure.value).toContain("connection was interrupted");
  expect(generation.showProgressLabel.value).toBe(false);
  expect(generation.busy.value).toBe(false);
  expect(generation.canRetry.value).toBe(true);
  await generation.generate();
  expect(chat.value.messages).toHaveLength(2);
  expect(chat.value.messages.at(-1)?.content).toBe("Answer");
  expect(generation.failure.value).toBe("");
  expect(generation.canRetry.value).toBe(false);
});

function mockActiveStream(content: string) {
  const { promise: events, resolve: connect } =
    Promise.withResolvers<ReadableStreamDefaultController<Uint8Array>>();

  const encoder = new TextEncoder();

  const encode = (event: object) =>
    encoder.encode(`data: ${JSON.stringify(event)}\n\n`);

  generate.mockImplementationOnce(async (_url, options) => {
    return new Response(
      new ReadableStream({
        start(controller) {
          connect(controller);

          for (const event of [
            { type: "start", messageId: "reply" },
            { type: "text", text: content },
          ]) {
            controller.enqueue(encode(event));
          }

          options.signal.addEventListener(
            "abort",
            () => controller.error(new DOMException("Stopped", "AbortError")),
            { once: true },
          );
        },
      }),
    );
  });

  return async (content: string) => {
    const controller = await events;
    controller.enqueue(encode({ type: "text", text: content }));
    controller.enqueue(encode({ type: "done", status: "completed" }));
    controller.close();
  };
}

it("replaces the spinner with an unread dot after leaving a generating chat", async () => {
  const { session } = useUserSession();
  const router = useRouter();
  const previousSession = session.value;
  const previousRoute = router.currentRoute.value.fullPath;
  session.value = {
    id: "test-session",
    user: {
      id: "owner",
      githubLogin: "fixture",
      name: "Fixture",
      avatarUrl: "",
    },
  };

  try {
    const wrapper = await mountSuspended(WorkspaceList, {
      route: "/chats/chat?category=all",
      props: {
        heading: "All chats",
        loading: false,
        failed: false,
        items: ["chat", "other-chat"].map((id) => ({
          id,
          title: id,
          preview: "",
          categoryId: null,
          updatedAt: "2026-11-07T00:00:00Z",
        })),
      },
    });

    const chatLink = () => wrapper.get('a[href="/chats/chat?category=all"]');
    const otherLink = wrapper.get('a[href="/chats/other-chat?category=all"]');
    const complete = mockActiveStream("Partial answer");
    const { generation, unmount } = await setup();
    generation.draft.value = "Question";
    const sending = generation.send();

    await vi.waitFor(() => {
      expect(chatLink().get('[role="status"]').text()).toBe("Generating…");
    });

    await router.push("/chats/other-chat?category=all");
    unmount();
    expect(otherLink.attributes("aria-current")).toBe("page");
    expect(chatLink().get('[role="status"]').text()).toBe("Generating…");

    await complete(" continued");
    await sending;
    expect(chatLink().get('[role="status"]').text()).toBe("Unread response");
    expect(otherLink.find('[role="status"]').exists()).toBe(false);

    await router.push("/chats/chat?category=all");
    expect(router.currentRoute.value.params.id).toBe("chat");
    await vi.waitFor(() => {
      expect(chatLink().attributes("aria-current")).toBe("page");
      expect(chatLink().find('[role="status"]').exists()).toBe(false);
    });
    wrapper.unmount();
  } finally {
    session.value = previousSession;
    await router.replace(previousRoute);
  }
});

it.each(["completed", "stopped"])(
  "continues generation after leaving and handles a %s response after reopening",
  async (status) => {
    save.mockResolvedValue(undefined);
    const complete = mockActiveStream("Partial answer");
    const { chat, refresh, generation, unmount } = await setup();
    generation.draft.value = "Question";
    const sending = generation.send();
    await vi.waitFor(() =>
      expect(chat.value.messages.at(-1)?.content).toBe("Partial answer"),
    );
    unmount();

    const signal = generate.mock.calls[0]![1].signal;
    expect(signal.aborted).toBe(false);

    const reopened = ref<Conversation | null>(null);

    const { result: reopenedGeneration, unmount: unmountReopened } =
      await mountComposable(() =>
        useChatGeneration(reopened, vi.fn(), undefined, ref("chat")),
      );

    expect(reopened.value?.messages.at(-1)?.content).toBe("Partial answer");
    expect(reopenedGeneration.canStop.value).toBe(true);
    expect(reopenedGeneration.stopping.value).toBe(false);
    await reopenedGeneration.generate();
    expect(generate).toHaveBeenCalledOnce();

    if (status === "stopped") {
      refresh.mockImplementationOnce(async () => {
        chat.value = {
          ...chat.value,
          generationId: null,
          messages: chat.value.messages.map((message) =>
            message.id === "reply"
              ? { ...message, status: "stopped" }
              : message,
          ),
        };
      });
      reopenedGeneration.stop();
      expect(reopenedGeneration.canStop.value).toBe(false);
      expect(reopenedGeneration.stopping.value).toBe(true);
    } else {
      await complete(" continued");
    }

    await sending;
    expect(signal.aborted).toBe(status === "stopped");
    expect(reopened.value?.messages.at(-1)).toMatchObject({
      content:
        status === "stopped" ? "Partial answer" : "Partial answer continued",
      status,
    });
    expect(reopenedGeneration.busy.value).toBe(false);
    expect(reopenedGeneration.canStop.value).toBe(false);
    expect(reopenedGeneration.stopping.value).toBe(false);
    unmountReopened();
  },
);

it("stops one chat while another chat continues generating", async () => {
  save.mockResolvedValue(undefined);
  const completeFirst = mockActiveStream("First answer");
  mockActiveStream("Second answer");

  const first = await setup([], "first");
  first.generation.draft.value = "First question";
  const firstSending = first.generation.send();
  await vi.waitFor(() => expect(first.generation.canStop.value).toBe(true));
  first.unmount();

  const second = await setup([], "second");
  second.refresh.mockImplementationOnce(async () => {
    second.chat.value.messages.at(-1)!.status = "stopped";
    second.chat.value.generationId = null;
  });
  second.generation.draft.value = "Second question";
  const secondSending = second.generation.send();
  await vi.waitFor(() => expect(second.generation.canStop.value).toBe(true));

  second.generation.stop();
  await secondSending;

  expect(generate.mock.calls[0]![1].signal.aborted).toBe(false);
  expect(generate.mock.calls[1]![1].signal.aborted).toBe(true);
  expect(second.chat.value.messages.at(-1)).toMatchObject({
    content: "Second answer",
    status: "stopped",
  });

  await completeFirst(" continued");
  await firstSending;
  expect(first.chat.value.messages.at(-1)).toMatchObject({
    content: "First answer continued",
    status: "completed",
  });
  second.unmount();
});

it("clears and aborts the active stream on sign-out after leaving the chat", async () => {
  const { session } = useUserSession();
  session.value = {
    id: "test-session",
    user: {
      id: "owner",
      githubLogin: "fixture",
      name: "Fixture",
      avatarUrl: "",
    },
  };
  mockActiveStream("Partial answer");
  const { generation, refresh, unmount } = await setup();
  generation.draft.value = "Question";
  const sending = generation.send();
  await vi.waitFor(() => expect(generation.canStop.value).toBe(true));
  unmount();

  const { $activeChatGenerations } = useNuxtApp();
  expect($activeChatGenerations.value.has("chat")).toBe(true);

  session.value = {};
  await sending;

  expect(generate.mock.calls[0]![1].signal.aborted).toBe(true);
  expect($activeChatGenerations.value.size).toBe(0);
  expect(refresh).not.toHaveBeenCalled();
});

it.each(["", "Partial answer"])(
  "stops generation and waits for the server to save the answer (%j)",
  async (content) => {
    save.mockResolvedValue(undefined);
    mockActiveStream(content);
    const { chat, refresh, generation, unmount } = await setup();

    const { promise: committed, resolve: commit }: PromiseWithResolvers<void> =
      Promise.withResolvers();

    refresh
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async () => {
        await committed;
        chat.value.messages.at(-1)!.status = "stopped";
        chat.value.generationId = null;
      });

    generation.stop();
    expect(generation.stopping.value).toBe(false);
    generation.draft.value = "Question";
    const sending = generation.send();
    await vi.waitFor(() => expect(generation.canStop.value).toBe(true));
    expect(chat.value.messages.at(-1)?.content).toBe(content);

    generation.stop();
    generation.stop();
    expect(generate.mock.calls[0]![1].signal.aborted).toBe(true);
    expect(generation.canStop.value).toBe(false);
    expect(generation.stopping.value).toBe(true);
    await vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(2));
    expect(generation.progressLabel.value).toBe("Stopping response…");
    expect(generation.busy.value).toBe(true);
    expect(generation.failure.value).toBe("");
    generation.draft.value = "Next question";
    await generation.send();
    await generation.generate();
    expect(generate).toHaveBeenCalledTimes(1);

    commit();
    await sending;
    expect(chat.value.messages.at(-1)).toMatchObject({
      content,
      status: "stopped",
    });
    expect(generation.busy.value).toBe(false);
    expect(generation.stopping.value).toBe(false);
    expect(generation.showProgressLabel.value).toBe(false);
    expect(generation.canRetry.value).toBe(true);
    expect(generation.failure.value).toBe("");

    if (content) {
      await generation.send();
      expect(save).toHaveBeenCalledTimes(2);
    } else {
      await generation.generate();
      expect(
        save.mock.calls.filter(([url]) => url === "/api/chats/chat/messages"),
      ).toHaveLength(1);
    }

    expect(generate).toHaveBeenCalledTimes(2);
    expect(generation.busy.value).toBe(false);
    unmount();
  },
);

it.each(["offline", "timeout", "navigation"])(
  "handles %s while waiting for a stopped response to be saved",
  async (scenario) => {
    save.mockResolvedValue(undefined);
    mockActiveStream("Partial answer");
    const { chat, refresh, generation, unmount } = await setup();
    generation.draft.value = "Question";
    const sending = generation.send();
    await vi.waitFor(() => expect(generation.canStop.value).toBe(true));

    if (scenario === "offline") {
      refresh.mockRejectedValueOnce(new Error("Offline"));
    }

    vi.useFakeTimers();

    try {
      generation.stop();
      await vi.advanceTimersByTimeAsync(0);
      expect(refresh).toHaveBeenCalledTimes(1);

      if (scenario === "navigation") unmount();
      await vi.advanceTimersByTimeAsync(10_000);
      await sending;
      expect(generation.canStop.value).toBe(false);
      expect(generation.stopping.value).toBe(false);
      expect(generation.busy.value).toBe(true);
      expect(generation.canRetry.value).toBe(false);
      expect(chat.value.messages.at(-1)?.content).toBe("Partial answer");

      if (scenario === "offline") {
        expect(generation.failure.value).toContain(
          "Could not reload this chat",
        );
      } else {
        expect(generation.failure.value).toContain(
          "response is still stopping",
        );
      }
    } finally {
      unmount();
      vi.useRealTimers();
    }
  },
);

it("preserves an oversized draft without saving or starting AI", async () => {
  const { chat, generation } = await setup();
  const content = "あ".repeat(2001);
  generation.draft.value = content;
  await generation.send();
  expect(generation.draft.value).toBe(content);
  expect(generation.failure.value).toContain("2,000");
  expect(chat.value.messages).toEqual([]);
  expect(save).not.toHaveBeenCalled();
  expect(generate).not.toHaveBeenCalled();
});

it("starts an unanswered saved question when mounted", async () => {
  const { chat, generation } = await setup([
    {
      id: "question",
      role: "user",
      content: "Question",
      status: "completed",
      replyToId: null,
      createdAt: new Date().toISOString(),
    },
  ]);

  await vi.waitFor(() => {
    expect(generation.sending.value).toBe(false);
    expect(chat.value.messages.at(-1)?.content).toBe("Answer");
    expect(save).toHaveBeenCalledWith("/api/chats/chat/title", {
      method: "POST",
    });
  });
  expect(generate).toHaveBeenCalledTimes(1);
});

it("starts an unanswered question loaded after mounting only once", async () => {
  const chat = ref<Conversation | null>(null);
  await mountComposable(() => useChatGeneration(chat, vi.fn()));
  expect(generate).not.toHaveBeenCalled();

  const saved: Conversation = {
    id: "delayed-chat",
    title: "Loaded chat",
    generationId: null,
    messages: [
      {
        id: "question",
        role: "user",
        content: "Question",
        status: "completed",
        replyToId: null,
        createdAt: new Date().toISOString(),
      },
    ],
  };

  chat.value = structuredClone(saved);
  await vi.waitFor(() => {
    expect(chat.value?.messages.at(-1)?.content).toBe("Answer");
  });
  // A later refresh must not automatically retry an unanswered snapshot.
  chat.value = structuredClone(saved);
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  expect(generate).toHaveBeenCalledTimes(1);
});
