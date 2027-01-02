import { useResizeObserver } from "@vueuse/core";
import { nextTick, ref, watch, type WatchSource } from "vue";
import type { ChatMessage } from "#shared/types/chat";

export function useChatScroll(
  getMessages: () => readonly ChatMessage[] | undefined,
  showProgressLabel: WatchSource<boolean>,
) {
  const messagePane = ref<HTMLElement>();
  const messageContent = ref<HTMLElement>();
  const followBottom = ref(true);
  const hasNewMessages = ref(false);
  let lastScrollTop = 0;

  function scrollToBottom() {
    const pane = messagePane.value;
    if (!pane) return;
    followBottom.value = true;
    hasNewMessages.value = false;
    pane.scrollTop = pane.scrollHeight;
    lastScrollTop = pane.scrollTop;
  }

  function onScroll() {
    const pane = messagePane.value;
    if (!pane) return;

    const atBottom =
      pane.scrollHeight - pane.scrollTop - pane.clientHeight < 80;

    if (atBottom) {
      followBottom.value = true;
    } else if (pane.scrollTop < lastScrollTop) {
      followBottom.value = false;
    }

    lastScrollTop = pane.scrollTop;
    if (followBottom.value) hasNewMessages.value = false;
  }

  watch(
    [messagePane, messageContent],
    ([pane, content]) => {
      if (!pane || !content) return;
      scrollToBottom();
    },
    { flush: "post" },
  );
  // Comark can change the content height after the message's nextTick.
  useResizeObserver([messagePane, messageContent], () => {
    if (followBottom.value) {
      scrollToBottom();
    } else {
      onScroll();
    }
  });

  watch(
    () =>
      new Map(getMessages()?.map((message) => [message.id, message.content])),
    async (messages, previous) => {
      if (
        !followBottom.value &&
        [...messages].some(
          ([id, content]) => content.trim() && content !== previous?.get(id),
        )
      ) {
        hasNewMessages.value = true;
      }

      await nextTick();
      if (followBottom.value) scrollToBottom();
    },
  );

  watch(showProgressLabel, async () => {
    await nextTick();
    if (followBottom.value) scrollToBottom();
  });

  return {
    messagePane,
    messageContent,
    followBottom,
    hasNewMessages,
    scrollToBottom,
    onScroll,
  };
}
