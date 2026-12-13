<script setup lang="ts">
import { useResizeObserver } from "@vueuse/core";
import type { Conversation } from "#shared/types/chat";
import type { CategoriesResponse } from "#shared/types/workspace";
import { sortCategoriesByCount } from "#shared/utils/categories";
import { assertNavigationSucceeded } from "~/utils/navigation";

const props = defineProps<{ chatId: string; initialDraft?: string }>();
const emit = defineEmits<{ created: [id: string] }>();
const activeId = ref(props.chatId);
const navigationFailure = ref("");

const route = useRoute();
const { $displayChatTitle: displayChatTitle } = useNuxtApp();

const { filter, location, categoryId, selectedCategoryName, resetListScroll } =
  useWorkspace();

const chat = ref<Conversation | null>(null);

const {
  draft,
  persisted,
  busy: generating,
  sending,
  canStop,
  stopping,
  showProgressLabel,
  progressLabel,
  failure: generationFailure,
  canRetry,
  lastReply,
  send,
  generate,
  stop,
} = useChatGeneration(
  chat,
  () => refreshConversation(true),
  props.chatId
    ? undefined
    : {
        categoryId: () => categoryId.value,
        onCreated(created) {
          activeId.value = created.id;
          emit("created", created.id);
          // URL changes keep this session and its active stream mounted.
          void Promise.resolve()
            .then(() =>
              navigateTo(
                location(
                  `/chats/${created.id}`,
                  created.categoryId ?? "uncategorized",
                ),
                { replace: true },
              ),
            )
            .then((result) => {
              if (result === false || result instanceof Error) {
                navigationFailure.value =
                  "Your chat was saved. You can reopen it from the chat list.";
              }
            })
            .catch(() => {
              navigationFailure.value =
                "Your chat was saved. You can reopen it from the chat list.";
            });
        },
      },
  activeId,
);

if (!props.chatId && props.initialDraft) draft.value = props.initialDraft;

const requestFetch = useRequestFetch();

const refreshConversation = useChatRefresh(chat, activeId, sending, (id) =>
  requestFetch<Conversation>(
    `/api/chats/${id}`,
    stopping.value ? { timeout: 10_000, retry: 0 } : undefined,
  ),
);

const {
  data: initialChat,
  error,
  status,
  refresh,
} = await useAsyncData(`chat-session:${useId()}`, () => refreshConversation(), {
  deep: true,
  lazy: true,
});

// Use the hydrated snapshot if the session did not attach to an active stream.
chat.value ??= initialChat.value ?? null;

const visibleMessages = computed(() =>
  chat.value?.messages.filter(
    (message) =>
      message.role !== "assistant" ||
      message.status !== "generating" ||
      !!message.content.trim(),
  ),
);

function messageClass(role: string) {
  return role === "user" ? "chat-user-message" : "chat-assistant-message";
}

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
  if (followBottom.value) scrollToBottom();
  else onScroll();
});

watch(
  () => new Map(chat.value?.messages.map((m) => [m.id, m.content])),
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

function onScroll() {
  const pane = messagePane.value;

  if (pane) {
    const atBottom =
      pane.scrollHeight - pane.scrollTop - pane.clientHeight < 80;

    if (atBottom) followBottom.value = true;
    else if (pane.scrollTop < lastScrollTop) followBottom.value = false;
    lastScrollTop = pane.scrollTop;
    if (followBottom.value) hasNewMessages.value = false;
  }
}

const { data: categories } = useNuxtData<CategoriesResponse>(
  "workspace-categories",
);

const categoryOptions = computed(() => [
  { label: "Uncategorized", value: "uncategorized" },
  ...sortCategoriesByCount(categories.value?.items ?? []).map((item) => ({
    label: item.name,
    value: item.id,
  })),
]);

const categoryName = computed(
  () =>
    categoryOptions.value.find(
      (item) => item.value === (chat.value?.categoryId ?? "uncategorized"),
    )?.label ?? "Uncategorized",
);

const assignment = ref(false);
const deletion = ref(false);
const target = ref("uncategorized");
const busy = ref(false);
const failure = ref("");
const noteHandoff = useNoteDraftHandoff();

const {
  phase: notePhase,
  busy: creatingNote,
  open: noteDialog,
  failure: noteFailure,
  failureTitle: noteFailureTitle,
  confirm: confirmNote,
  create: createNote,
} = useChatNoteDraft(
  () => activeId.value,
  (draft) =>
    noteHandoff.open({
      draft,
      returnTo: location(`/chats/${activeId.value}`),
    }),
);

const canCreateNote = computed(
  () =>
    persisted.value &&
    !generating.value &&
    !creatingNote.value &&
    !!chat.value?.messages.some(
      (m) =>
        m.role === "assistant" && m.status === "completed" && m.content.trim(),
    ),
);

watch(
  [() => chat.value?.id, () => chat.value?.categoryId],
  async ([id, category], [previousId, previousCategory]) => {
    // Explicit saves handle their own navigation.
    if (
      busy.value ||
      !id ||
      id !== previousId ||
      route.path !== `/chats/${id}` ||
      filter.value !== (previousCategory ?? "uncategorized")
    ) {
      return;
    }

    const nextFilter = category ?? "uncategorized";
    if (filter.value === nextFilter) return;

    await navigateTo(location(route.path, nextFilter), { replace: true });
  },
);

watch(
  [() => categories.value?.items, () => chat.value?.categoryId, sending],
  () => {
    const currentCategory = chat.value?.categoryId;

    if (
      sending.value ||
      !currentCategory ||
      !categories.value ||
      categories.value.items.some((item) => item.id === currentCategory)
    ) {
      return;
    }

    // Recheck the server after a shared Category disappears, outside the stream.
    void refreshConversation().catch(() => {
      navigationFailure.value =
        "Could not reload this chat's category. Please reload the page.";
    });
  },
);

function assign() {
  target.value = chat.value?.categoryId ?? "uncategorized";
  failure.value = "";
  assignment.value = true;
}

async function saveCategory() {
  if (busy.value || !chat.value) return;

  const categoryId = target.value === "uncategorized" ? null : target.value;

  if (categoryId === (chat.value.categoryId ?? null)) {
    assignment.value = false;

    return;
  }

  busy.value = true;
  failure.value = "";
  navigationFailure.value = "";
  const id = chat.value.id;
  let result;

  try {
    result = await $fetch<{ categoryId: string | null }>(`/api/chats/${id}`, {
      method: "PATCH",
      body: { categoryId },
    });
  } catch {
    failure.value = "Could not change the category. Please try again.";
    busy.value = false;

    return;
  }

  assignment.value = false;

  if (chat.value?.id === id) chat.value.categoryId = result.categoryId;

  try {
    try {
      if (route.path === `/chats/${id}`) {
        assertNavigationSucceeded(
          await navigateTo(
            location(route.path, result.categoryId ?? "uncategorized"),
            {
              replace: true,
            },
          ),
        );
      }
    } finally {
      await refreshNuxtData(["workspace-list", "workspace-categories"]);
    }

    resetListScroll();
  } catch {
    navigationFailure.value =
      "The category was saved, but the view could not be refreshed. Reload to see the latest category.";
  } finally {
    busy.value = false;
  }
}

async function remove() {
  if (busy.value || !chat.value) return;
  busy.value = true;
  failure.value = "";

  try {
    await $fetch(`/api/chats/${chat.value.id}`, { method: "DELETE" });
    deletion.value = false;
    await refreshNuxtData(["workspace-list", "workspace-categories"]);
    await navigateTo(location("/chats"));
    resetListScroll();
  } catch {
    failure.value = "Could not delete the chat. Please try again.";
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="chat-page">
    <WorkspaceToolbar>
      <template v-if="chat">
        <UButton
          color="primary"
          variant="solid"
          class="min-w-20 shrink-0"
          :disabled="!canCreateNote"
          @click="confirmNote"
        >
          Generate draft
        </UButton>
        <div class="chat-secondary-actions">
          <UButton
            color="neutral"
            variant="soft"
            class="chat-category-action"
            :title="`Category: ${categoryName}`"
            :aria-label="`Category: ${categoryName}`"
            :disabled="generating || creatingNote || !persisted"
            @click="assign"
          >
            <span class="truncate">
              <span class="chat-category-prefix">Category: </span>
              {{ categoryName }}
            </span>
          </UButton>
          <UButton
            color="neutral"
            variant="soft"
            class="min-w-16"
            :disabled="generating || creatingNote || !persisted"
            @click="
              failure = '';
              deletion = true;
            "
          >
            Delete
          </UButton>
        </div>
      </template>
      <UBadge
        v-else-if="!chatId && !error && selectedCategoryName"
        color="neutral"
        variant="outline"
        icon="i-lucide-folder"
        class="new-chat-category"
        :title="selectedCategoryName"
        :aria-label="`Category: ${selectedCategoryName}`"
        :ui="{ leadingIcon: 'size-4 shrink-0 text-dimmed' }"
      >
        <span class="min-w-0 truncate">{{ selectedCategoryName }}</span>
      </UBadge>
    </WorkspaceToolbar>
    <ContentLoading
      v-if="!chat && chatId && (status === 'idle' || status === 'pending')"
    />
    <UAlert
      v-else-if="error && !chat"
      title="Could not open this chat"
      color="error"
      class="m-4 w-auto"
    >
      <template #description>
        <UButton color="neutral" variant="link" @click="refresh()">
          Try again
        </UButton>
      </template>
    </UAlert>
    <div v-else-if="chat" class="chat-session">
      <div ref="messagePane" class="chat-messages" @scroll="onScroll">
        <div ref="messageContent" class="chat-inner space-y-6">
          <h1 class="text-2xl font-semibold wrap-break-word">
            <TypewriterText :text="displayChatTitle(chat)" />
          </h1>
          <div
            v-for="message in visibleMessages"
            :key="message.id"
            :class="messageClass(message.role)"
          >
            <template v-if="message.role === 'user'">
              {{ message.content }}
            </template>
            <template v-else>
              <MarkdownContent
                :content="message.content"
                :streaming="message.status === 'generating'"
              />
              <p
                v-if="message.status === 'stopped'"
                class="text-sm text-dimmed"
              >
                Response stopped.
              </p>
              <p
                v-else-if="message.status === 'failed'"
                class="text-sm text-error"
              >
                Could not complete the response.
              </p>
            </template>
          </div>
          <ChatProgressLabel v-if="showProgressLabel" :label="progressLabel" />
        </div>
      </div>
      <div class="chat-composer-container">
        <UButton
          v-if="!followBottom"
          type="button"
          color="neutral"
          variant="outline"
          icon="i-lucide-arrow-down"
          class="chat-scroll-bottom"
          aria-label="Scroll to latest message"
          title="Scroll to latest message"
          @click="scrollToBottom"
        >
          <span v-if="hasNewMessages">New messages</span>
        </UButton>
        <div class="chat-inner space-y-3">
          <p
            v-if="chat.generationId && !sending"
            class="text-sm text-dimmed"
            role="status"
          >
            This conversation has an active response. Reload this page to check
            for updates.
          </p>
          <UAlert
            v-if="navigationFailure"
            :title="navigationFailure"
            color="error"
          />
          <UAlert
            v-if="generationFailure"
            :title="generationFailure"
            color="error"
            role="alert"
          />
          <UButton
            v-if="canRetry"
            color="neutral"
            variant="soft"
            icon="i-lucide-rotate-ccw"
            @click="generate"
          >
            Try again
          </UButton>
          <ChatComposer
            v-model="draft"
            :busy="sending"
            :can-stop="canStop"
            :stopping="stopping"
            :disabled="generating || creatingNote || (canRetry && !lastReply)"
            @send="send"
            @stop="stop"
          />
        </div>
      </div>
    </div>
    <div v-else class="new-chat">
      <div class="new-chat-content">
        <UAlert
          v-if="generationFailure"
          :title="generationFailure"
          color="error"
          class="mb-4"
          role="alert"
        />
        <ChatComposer
          v-model="draft"
          :busy="sending"
          :autofocus="!!initialDraft"
          @send="send"
        />
      </div>
    </div>
    <UModal
      v-model:open="noteDialog"
      :title="
        notePhase === 'generating'
          ? 'Generating your draft…'
          : notePhase === 'failed'
            ? noteFailureTitle
            : 'Generate a draft from this chat?'
      "
      :dismissible="!creatingNote"
      :close="false"
    >
      <template #body>
        <template v-if="creatingNote">
          <p>
            AI is organizing this conversation into a draft. You can review,
            edit or discard it when ready.
          </p>
          <p
            class="mt-4 flex items-center gap-2 text-primary"
            role="status"
            aria-live="polite"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="motion-safe:animate-spin"
            />
            Organizing conversation…
          </p>
        </template>
        <UAlert
          v-else-if="notePhase === 'failed'"
          :title="noteFailure"
          color="error"
          role="alert"
        />
        <p v-else>
          AI will organize this conversation into a draft. You can review and
          edit it before saving.
        </p>
      </template>
      <template v-if="!creatingNote" #footer>
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11"
          @click="noteDialog = false"
        >
          {{ notePhase === "failed" ? "Back to chat" : "Cancel" }}
        </UButton>
        <UButton class="min-h-11" @click="createNote">
          {{ notePhase === "failed" ? "Try again" : "Generate" }}
        </UButton>
      </template>
    </UModal>
    <UModal
      v-model:open="assignment"
      title="Change category"
      :dismissible="!busy"
      :close="!busy"
    >
      <template #body>
        <UAlert v-if="failure" :title="failure" color="error" class="mb-4" />
        <UFormField label="Category">
          <USelect
            v-model="target"
            :items="categoryOptions"
            :disabled="busy"
            class="w-full"
          />
        </UFormField>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="ghost"
          :disabled="busy"
          @click="assignment = false"
        >
          Cancel
        </UButton>
        <UButton :loading="busy" @click="saveCategory">Save</UButton>
      </template>
    </UModal>
    <UModal
      v-model:open="deletion"
      title="Delete chat"
      :dismissible="!busy"
      :close="!busy"
    >
      <template #body>
        <UAlert v-if="failure" :title="failure" color="error" class="mb-4" />
        <p>
          Permanently delete this conversation and all its messages? This cannot
          be undone.
        </p>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="ghost"
          :disabled="busy"
          @click="deletion = false"
        >
          Cancel
        </UButton>
        <UButton color="error" :loading="busy" @click="remove">
          Delete chat
        </UButton>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.new-chat {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px 32px;
}
.new-chat-category {
  min-width: 0;
  max-width: 100%;
  gap: 6px;
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--ui-bg-muted);
  font-size: 12px;
  line-height: 16px;
}
.new-chat-content {
  width: 100%;
  max-width: 800px;
}
.chat-session {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
}
.chat-secondary-actions {
  display: flex;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
}
.chat-secondary-actions :deep(> button) {
  flex-shrink: 0;
}
.chat-secondary-actions :deep(> .chat-category-action) {
  min-width: 0;
  flex-shrink: 1;
}
.chat-messages {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.chat-inner {
  width: 100%;
  max-width: 800px;
  margin-inline: auto;
  padding: 16px 32px;
}
.chat-user-message {
  width: 70%;
  margin-left: auto;
  padding: 16px;
  background: var(--ui-bg-muted);
  border: 1px solid var(--ui-border);
  border-radius: 4px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.chat-assistant-message {
  padding-block: 16px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  line-height: 1.6;
}
.chat-composer-container {
  position: relative;
  flex-shrink: 0;
  padding-bottom: env(safe-area-inset-bottom);
}
.chat-scroll-bottom {
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  min-width: 44px;
  min-height: 44px;
  justify-content: center;
  border-radius: 999px;
  background: var(--ui-bg);
  box-shadow: 0 2px 8px rgb(0 0 0 / 15%);
}
@media (max-width: 767px) {
  .chat-category-prefix {
    display: none;
  }
  .new-chat {
    padding: 8px;
  }
  .chat-inner {
    padding: 16px;
  }
}
.chat-page {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
}
</style>
