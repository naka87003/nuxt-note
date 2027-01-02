<script setup lang="ts">
import { INPUT_LIMITS } from "#shared/utils/input-limits";
const value = defineModel<string>({ default: "" });

const props = defineProps<{
  busy?: boolean;
  canStop?: boolean;
  stopping?: boolean;
  disabled?: boolean;
  autofocus?: boolean;
}>();

const textarea = useTemplateRef("textarea");

function focusInput() {
  if (!props.busy && !props.disabled) textarea.value?.textareaRef?.focus();
}

onMounted(() => {
  if (props.autofocus) {
    focusInput();
    const end = value.value.length;
    textarea.value?.textareaRef?.setSelectionRange(end, end);
  }
});

const emit = defineEmits<{ send: []; stop: [] }>();

const canSend = computed(
  () =>
    !props.busy &&
    !props.disabled &&
    !!value.value.trim() &&
    value.value.length <= INPUT_LIMITS.chatMessage,
);

function send() {
  if (canSend.value) emit("send");
}

function keydown(event: KeyboardEvent) {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    send();
  }
}
</script>
<template>
  <form class="chat-composer" @click.self="focusInput" @submit.prevent="send">
    <UTextarea
      ref="textarea"
      v-model="value"
      :disabled="busy || disabled"
      variant="none"
      autoresize
      :rows="1"
      :maxrows="7"
      :maxlength="INPUT_LIMITS.chatMessage"
      class="min-w-0 flex-1"
      :ui="{
        base: 'min-h-6 max-h-40 overflow-y-auto p-0 text-base/6 text-default max-md:min-h-11 max-md:py-2.5',
      }"
      aria-label="Message"
      placeholder="Ask anything…"
      @keydown="keydown"
    />
    <UButton
      v-if="canStop || stopping"
      type="button"
      :disabled="stopping"
      class="chat-send"
      aria-label="Stop response"
      title="Stop response"
      @click="emit('stop')"
    >
      <UIcon name="i-lucide-square" class="size-4 fill-current" />
    </UButton>
    <UButton
      v-else
      type="submit"
      :disabled="!canSend"
      class="chat-send"
      aria-label="Send message"
    >
      <img src="/icons/chat-send.svg" alt="" width="20" height="20" />
    </UButton>
  </form>
</template>

<style scoped>
.chat-composer {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 56px;
  padding: 12px 12px 12px 19.2px;
  gap: 12px;
  border: 1px solid var(--ui-border);
  border-radius: 28.8px;
  background: var(--ui-bg);
}
.chat-send {
  flex-shrink: 0;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 6px;
  border-radius: 999px;
}
@media (max-width: 767px) {
  .chat-send {
    width: 44px;
    height: 44px;
  }
  .chat-composer {
    padding-block: 6px;
  }
}
</style>
