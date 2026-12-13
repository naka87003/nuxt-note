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

  if (import.meta.client) {
    const { user } = useUserSession();
    watch(
      () => user.value?.id,
      () => {
        for (const generation of activeChatGenerations.value.values()) {
          generation.abort();
        }

        activeChatGenerations.value.clear();
        generatedChatTitles.clear();
      },
      { flush: "sync" },
    );
  }

  function displayChatTitle({ id, title }: Pick<Conversation, "id" | "title">) {
    return title || generatedChatTitles.get(id) || "Untitled chat";
  }

  return {
    provide: { activeChatGenerations, generatedChatTitles, displayChatTitle },
  };
});
