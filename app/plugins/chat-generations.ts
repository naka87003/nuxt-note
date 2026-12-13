import { useDocumentVisibility } from "@vueuse/core";
import type { Conversation } from "#shared/types/chat";

export interface ActiveChatGeneration {
  id: string;
  readonly chat: Conversation | null | undefined;
  readonly failure: string;
  canStop: boolean;
  stopping: boolean;
  progressLabel: string;
  stop: () => void;
  abort: () => void;
}

export default defineNuxtPlugin(() => {
  const activeChatGenerations = ref(new Map<string, ActiveChatGeneration>());
  const generatedChatTitles = reactive(new Map<string, string>());
  const unreadChatIds = reactive(new Set<string>());
  const { currentRoute } = useRouter();
  const visibility = useDocumentVisibility();

  const visibleChatId = computed(() => {
    const { path, params } = currentRoute.value;

    if (
      visibility.value === "visible" &&
      path.startsWith("/chats/") &&
      typeof params.id === "string"
    ) {
      return params.id;
    }
  });

  if (import.meta.client) {
    const { user } = useUserSession();

    watch(
      visibleChatId,
      (id) => {
        if (id) unreadChatIds.delete(id);
      },
      { flush: "sync" },
    );

    watch(
      () => user.value?.id,
      () => {
        for (const generation of activeChatGenerations.value.values()) {
          generation.abort();
        }

        activeChatGenerations.value.clear();
        generatedChatTitles.clear();
        unreadChatIds.clear();
      },
      { flush: "sync" },
    );
  }

  function markChatResponseCompleted(id: string) {
    if (id !== visibleChatId.value) unreadChatIds.add(id);
  }

  function displayChatTitle({ id, title }: Pick<Conversation, "id" | "title">) {
    return title || generatedChatTitles.get(id) || "Untitled chat";
  }

  return {
    provide: {
      activeChatGenerations,
      generatedChatTitles,
      displayChatTitle,
      unreadChatIds: readonly(unreadChatIds),
      markChatResponseCompleted,
    },
  };
});
