import { INPUT_LIMITS } from "#shared/utils/input-limits";
import type { ChatMessage, ChatStatus, Conversation } from "#shared/types/chat";
import type { ActiveChatGeneration } from "~/plugins/chat-generations";
import { readChatStream } from "~/utils/chat-stream";

export function useChatGeneration(
  chat: Ref<Conversation | null | undefined>,
  refresh: () => Promise<unknown>,
  creation?: {
    categoryId: () => string | null;
    onCreated: (chat: Conversation) => void;
  },
  activeId?: Ref<string>,
) {
  const {
    $activeChatGenerations: activeGenerations,
    $generatedChatTitles: generatedChatTitles,
    $markChatResponseCompleted: markChatResponseCompleted,
  } = useNuxtApp();

  const { user } = useUserSession();
  const { resetListScroll } = useWorkspace();

  const persisted = ref(!creation || !!chat.value);
  const savingMessage = ref(false);
  const failure = ref("");
  const draft = ref("");

  const activeGeneration = computed(() => {
    const id = activeId?.value || chat.value?.id;

    return id ? activeGenerations.value.get(id) : undefined;
  });

  const sending = computed(
    () => savingMessage.value || !!activeGeneration.value,
  );

  const canStop = computed(() => activeGeneration.value?.canStop ?? false);

  const stopping = computed(() => activeGeneration.value?.stopping ?? false);

  const progressLabel = computed(
    () =>
      activeGeneration.value?.progressLabel ??
      (savingMessage.value ? "Saving message…" : ""),
  );

  watch(
    () => activeGeneration.value?.chat,
    (snapshot) => {
      if (snapshot) chat.value = snapshot;
    },
    { immediate: true, flush: "sync" },
  );

  watch(
    () => activeGeneration.value?.failure,
    (message) => {
      if (message !== undefined) failure.value = message;
    },
    { immediate: true, flush: "sync" },
  );

  const busy = computed(() => sending.value || !!chat.value?.generationId);

  const lastQuestion = computed(() =>
    chat.value?.messages.findLast((m) => m.role === "user"),
  );

  const lastReply = computed(() =>
    chat.value?.messages.find((m) => m.replyToId === lastQuestion.value?.id),
  );

  const showProgressLabel = computed(
    () => sending.value && !failure.value && !!progressLabel.value,
  );

  const canRetry = computed(
    () =>
      !!lastQuestion.value &&
      persisted.value &&
      !busy.value &&
      (!lastReply.value ||
        ["failed", "stopped"].includes(lastReply.value.status)),
  );

  let pending:
    | {
        messageId: string;
        content: string;
        chatId?: string;
        categoryId?: string | null;
      }
    | undefined;

  let disposed = false;

  async function summarizeTitle(chatId: string) {
    const userId = user.value?.id;

    try {
      const result = await $fetch(`/api/chats/${chatId}/title`, {
        method: "POST",
      });

      if (!result?.title || user.value?.id !== userId) return;
      generatedChatTitles.set(chatId, result.title);
    } catch {
      // Keep the existing title; this must not interrupt the conversation.
    }
  }

  async function reloadAfterInterruption(
    chatId: string,
    attempt: ActiveChatGeneration,
  ) {
    await refresh();
    if (!attempt.stopping) return;

    // Disconnecting cancels the provider, but the server still needs to drain
    // its checkpoint and commit the partial answer before another send.
    const deadline = Date.now() + 10_000;

    while (chat.value?.generationId === attempt.id && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (activeGenerations.value.get(chatId) !== attempt) return;
      await refresh();
    }

    if (chat.value?.generationId === attempt.id) {
      failure.value =
        "The response is still stopping. Please reload this chat to check its status.";
    }
  }

  async function generate() {
    if (busy.value || !persisted.value || !chat.value || !lastQuestion.value) {
      return;
    }

    const target = chat.value;
    const questionId = lastQuestion.value.id;
    failure.value = "";

    const controller = new AbortController();
    activeGenerations.value.set(target.id, {
      id: crypto.randomUUID(),
      get chat() {
        return chat.value;
      },
      get failure() {
        return failure.value;
      },
      canStop: false,
      stopping: false,
      progressLabel: "Processing request…",
      stop: stopAttempt,
      abort: () => controller.abort(),
    });

    const attempt = activeGenerations.value.get(target.id);
    if (!attempt) return;

    function stopAttempt() {
      if (!attempt?.canStop || attempt.stopping) return;
      attempt.canStop = false;
      attempt.stopping = true;
      attempt.progressLabel = "Stopping response…";
      controller.abort();
    }

    let terminalStatus: ChatStatus | undefined;

    try {
      const response = await fetch(`/api/chats/${target.id}/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId: questionId, attemptId: attempt.id }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        if (response.status === 503) {
          throw new Error(
            "Response generation is currently unavailable. Please try again later.",
          );
        }

        if (response.status === 409) {
          throw new Error("This conversation has changed. Please try again.");
        }

        throw new Error("Could not generate a response. Please try again.");
      }

      let reply: ChatMessage | undefined;

      for await (const data of readChatStream(response.body)) {
        if (controller.signal.aborted) continue;

        if (data.type === "start") {
          target.generationId = attempt.id;
          attempt.canStop = true;
          reply = target.messages.find((m) => m.id === data.messageId);

          if (reply) {
            reply.content = "";
            reply.status = "generating";
          } else {
            target.messages.push({
              id: data.messageId,
              role: "assistant",
              content: "",
              status: "generating",
              replyToId: questionId,
              createdAt: new Date().toISOString(),
            });
            reply = target.messages.at(-1);
          }
        } else if (data.type === "progress") {
          attempt.progressLabel = data.label;
        } else if (data.type === "text" && reply) {
          if (data.text) attempt.progressLabel = "";
          reply.content += data.text;
        } else if (data.type === "done") {
          attempt.canStop = false;
          attempt.progressLabel = "";
          terminalStatus = data.status;
          if (reply) reply.status = data.status;
          if (data.title !== undefined) target.title = data.title;

          if (data.categoryId !== undefined) {
            target.categoryId = data.categoryId;
          }
        }
      }

      if (!terminalStatus) {
        throw new Error("The connection was interrupted. Please try again.");
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        failure.value =
          error instanceof Error
            ? error.message
            : "Could not generate a response. Please try again.";
      }
    } finally {
      attempt.canStop = false;
      attempt.progressLabel = attempt.stopping ? "Stopping response…" : "";

      if (activeGenerations.value.get(target.id) === attempt) {
        // A completed stream already contains the saved answer. Only failures
        // and interruptions need to reload the server's partial state.
        if (terminalStatus === "completed") {
          target.generationId = null;
          markChatResponseCompleted(target.id);
        } else {
          await reloadAfterInterruption(target.id, attempt).catch(() => {
            failure.value =
              "Could not reload this chat. Please reload the page.";
          });
        }
      }

      if (activeGenerations.value.get(target.id) === attempt) {
        activeGenerations.value.delete(target.id);
        void refreshNuxtData(["workspace-list", "workspace-categories"]).catch(
          () => {},
        );

        if (
          terminalStatus === "completed" &&
          questionId === target.messages.find((m) => m.role === "user")?.id
        ) {
          void summarizeTitle(target.id);
        }
      }
    }
  }

  function stop() {
    activeGeneration.value?.stop();
  }

  async function send() {
    if (busy.value || !draft.value.trim() || (!chat.value && !creation)) return;

    if (draft.value.length > INPUT_LIMITS.chatMessage) {
      failure.value = `Use at most ${INPUT_LIMITS.chatMessage.toLocaleString("en-US")} characters for the message.`;

      return;
    }

    const isNew = !persisted.value;
    const content = draft.value.trim();
    const categoryId = creation?.categoryId() ?? null;

    if (
      !pending ||
      pending.content !== content ||
      (isNew && pending.categoryId !== categoryId)
    ) {
      pending = {
        messageId: crypto.randomUUID(),
        content,
        ...(isNew ? { categoryId } : {}),
      };
    }

    if (isNew) {
      chat.value = {
        id: (pending.chatId ??= crypto.randomUUID()),
        title: null,
        categoryId,
        generationId: null,
        messages: [],
      };
    }

    const target = chat.value;
    if (!target) return;

    const message: ChatMessage = {
      id: pending.messageId,
      role: "user" as const,
      content,
      status: "completed",
      replyToId: null,
      createdAt: new Date().toISOString(),
    };

    target.messages.push(message);
    draft.value = "";
    savingMessage.value = true;
    failure.value = "";

    try {
      await $fetch(isNew ? "/api/chats" : `/api/chats/${target.id}/messages`, {
        method: "POST",
        body: pending,
      });
      persisted.value = true;
      pending = undefined;
    } catch {
      if (isNew) chat.value = null;
      else target.messages = target.messages.filter((m) => m.id !== message.id);
      if (!disposed && !draft.value) draft.value = content;
      failure.value = isNew
        ? "Could not create your chat. Please try again."
        : "Could not save your message. Please try again.";

      return;
    } finally {
      savingMessage.value = false;
    }

    if (!disposed && chat.value?.id === target.id) {
      if (isNew) creation?.onCreated(target);

      void refreshNuxtData(
        isNew ? ["workspace-list", "workspace-categories"] : "workspace-list",
      )
        .then(() => {
          if (!disposed) resetListScroll();
        })
        .catch(() => {});

      await generate();
    }
  }

  function resumeUnansweredQuestion() {
    if (lastQuestion.value && !lastReply.value && !chat.value?.generationId) {
      void generate();
    }
  }

  const mounted = ref(false);

  const stopWatchingInitialChat = watch(
    () => mounted.value && chat.value,
    (conversation) => {
      if (!conversation) return;
      stopWatchingInitialChat();
      resumeUnansweredQuestion();
    },
    { flush: "sync" },
  );

  onMounted(() => {
    mounted.value = true;
  });

  onBeforeUnmount(() => {
    disposed = true;
  });

  return {
    draft,
    persisted,
    busy,
    showProgressLabel,
    progressLabel,
    sending,
    canStop,
    stopping,
    failure,
    canRetry,
    lastReply,
    send,
    generate,
    stop,
  };
}
