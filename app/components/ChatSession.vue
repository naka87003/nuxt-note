<script setup lang="ts">
import type { DropdownMenuItem } from "@nuxt/ui";
import type { ChatDetailsUpdate, Conversation } from "#shared/types/chat";
import {
  categoryIdToOptionValue,
  categoryOptionValueToId,
  UNCATEGORIZED_OPTION_VALUE,
} from "#shared/utils/categories";
import { getErrorStatusMessage } from "~/utils/http-error";
import { assertNavigationSucceeded } from "~/utils/navigation";

const props = defineProps<{ chatId: string; initialDraft?: string }>();
const emit = defineEmits<{ created: [id: string] }>();
const activeId = ref(props.chatId);
const navigationFailure = ref("");

const route = useRoute();

const {
  $displayChatTitle: displayChatTitle,
  $generatedChatTitles: generatedChatTitles,
} = useNuxtApp();

const {
  filter,
  location,
  categoryId,
  categories,
  categoryOptions,
  resetListScroll,
} = useWorkspace();

const initialCategoryId = categoryId.value;

const { category: newChatCategory } = useCategorySelection(
  initialCategoryId,
  categories,
);

if (!props.chatId && initialCategoryId !== null) {
  watch(
    () => categories.value?.items,
    (items) => {
      if (
        !activeId.value &&
        items &&
        newChatCategory.value === initialCategoryId &&
        !items.some((item) => item.id === initialCategoryId)
      ) {
        newChatCategory.value = UNCATEGORIZED_OPTION_VALUE;
      }
    },
    { immediate: !!categories.value, once: true },
  );
}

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
        categoryId: () => categoryOptionValueToId(newChatCategory.value),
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

const lastMessageAt = computed(() => visibleMessages.value?.at(-1)?.createdAt);

function messageClass(role: string) {
  return role === "user" ? "chat-user-message" : "chat-assistant-message";
}

const {
  messagePane,
  messageContent,
  followBottom,
  hasNewMessages,
  scrollToBottom,
  onScroll,
} = useChatScroll(() => chat.value?.messages, showProgressLabel);

const categoryName = computed(
  () =>
    categoryOptions.value.find(
      (item) => item.value === categoryIdToOptionValue(chat.value?.categoryId),
    )?.label ?? "Uncategorized",
);

const editing = ref(false);
const deletion = ref(false);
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

const chatActions = computed<DropdownMenuItem[][]>(() => {
  const disabled = generating.value || creatingNote.value || !persisted.value;

  return [
    [
      {
        label: "Edit",
        icon: "i-lucide-pencil",
        disabled: busy.value || disabled,
        onSelect: startEditing,
      },
      {
        label: "Generate draft",
        icon: "i-lucide-file-text",
        disabled: !canCreateNote.value,
        onSelect: confirmNote,
      },
    ],
    [
      {
        label: "Delete",
        icon: "i-lucide-trash-2",
        color: "error",
        disabled,
        onSelect: startDeletion,
      },
    ],
  ];
});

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

function startEditing() {
  failure.value = "";
  editing.value = true;
}

function startDeletion() {
  failure.value = "";
  deletion.value = true;
}

async function saveChat(changes: ChatDetailsUpdate) {
  if (busy.value || generating.value || !chat.value) return;

  const titleChanged = changes.title !== undefined;
  const categoryChanged = changes.categoryId !== undefined;

  busy.value = true;
  failure.value = "";
  navigationFailure.value = "";
  const id = chat.value.id;
  let result;

  try {
    result = await $fetch<{
      title: string | null;
      categoryId: string | null;
    }>(`/api/chats/${id}`, {
      method: "PATCH",
      body: changes,
    });
  } catch (error) {
    failure.value =
      getErrorStatusMessage(error) === "Category not found"
        ? "The selected category is no longer available. Choose another category or select Uncategorized, then save again."
        : "Could not save the chat. Please try again.";
    busy.value = false;

    return;
  }

  editing.value = false;

  if (chat.value?.id === id) {
    if (titleChanged) chat.value.title = result.title;
    if (categoryChanged) chat.value.categoryId = result.categoryId;
  }

  try {
    try {
      if (categoryChanged && route.path === `/chats/${id}`) {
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
      await refreshNuxtData(
        categoryChanged
          ? ["workspace-list", "workspace-categories"]
          : ["workspace-list"],
      );
    }

    resetListScroll();
  } catch {
    navigationFailure.value =
      "The chat was saved, but the view could not be refreshed. Reload to see the latest details.";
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
      <template v-if="chat" #details>
        <WorkspaceContentHeader
          :category-name="categoryName"
          :actions="chatActions"
        >
          <template #title>
            <TypewriterText :text="displayChatTitle(chat)" />
          </template>
          <template #metadata>
            <template v-if="lastMessageAt">
              <span aria-hidden="true">·</span>
              <span>
                Last message
                <NuxtTime
                  :datetime="lastMessageAt"
                  locale="en-US"
                  month="short"
                  day="numeric"
                  hour="2-digit"
                  minute="2-digit"
                  hour-cycle="h23"
                />
              </span>
            </template>
          </template>
        </WorkspaceContentHeader>
      </template>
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
        <div ref="messageContent" class="chat-inner space-y-6 py-4">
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
        <div class="chat-inner space-y-3 py-4">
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
    <template v-else>
      <div class="new-chat-fields">
        <UFormField label="Category" name="category" class="w-full md:max-w-64">
          <USelect
            v-model="newChatCategory"
            :items="categoryOptions"
            :disabled="sending"
            size="xl"
            class="w-full"
          />
        </UFormField>
      </div>
      <div class="new-chat">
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
    </template>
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
    <ChatEditDialog
      v-if="chat"
      v-model:open="editing"
      :initial-title="chat.title ?? generatedChatTitles.get(chat.id) ?? ''"
      :initial-category-id="chat.categoryId ?? null"
      :category-options="categoryOptions"
      :saving="busy"
      :disabled="generating"
      :failure="failure"
      @save="saveChat"
    />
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
.new-chat-fields {
  padding: 16px 32px;
  border-bottom: 1px solid var(--ui-border);
}
.new-chat {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px 32px;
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
.chat-messages {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.chat-inner {
  width: 100%;
  max-width: 800px;
  margin-inline: auto;
  padding-inline: 32px;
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
  .new-chat-fields {
    padding: 16px;
  }
  .new-chat {
    padding: 8px;
  }
  .chat-inner {
    padding-inline: 16px;
  }
}
.chat-page {
  display: flex;
  flex: 1;
  min-height: 0;
  flex-direction: column;
}
</style>
