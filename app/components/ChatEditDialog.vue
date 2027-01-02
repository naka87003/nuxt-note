<script setup lang="ts">
import type { ChatDetailsUpdate } from "#shared/types/chat";
import {
  categoryIdToOptionValue,
  categoryOptionValueToId,
} from "#shared/utils/categories";
import { MAX_CHAT_TITLE_CHARACTERS } from "#shared/utils/input-limits";

const props = defineProps<{
  initialTitle: string;
  initialCategoryId: string | null;
  categoryOptions: { label: string; value: string }[];
  saving: boolean;
  disabled: boolean;
  failure: string;
}>();

const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ save: [changes: ChatDetailsUpdate] }>();
const formId = useId();
const title = ref("");
const category = ref(categoryIdToOptionValue(props.initialCategoryId));
const original = ref({ title: "", category: category.value });

watch(
  open,
  (isOpen) => {
    if (!isOpen) return;

    original.value = {
      title: props.initialTitle.trim(),
      category: categoryIdToOptionValue(props.initialCategoryId),
    };
    title.value = original.value.title;
    category.value = original.value.category;
  },
  { immediate: true },
);

const trimmedTitle = computed(() => title.value.trim());

const titleError = computed(() => {
  if (trimmedTitle.value === original.value.title) return undefined;
  if (!trimmedTitle.value) return "Title must not be blank.";

  if ([...trimmedTitle.value].length > MAX_CHAT_TITLE_CHARACTERS) {
    return `Title must be at most ${MAX_CHAT_TITLE_CHARACTERS} characters.`;
  }

  return undefined;
});

function submit() {
  if (props.saving || props.disabled || titleError.value) return;

  const changes: ChatDetailsUpdate = {};

  if (trimmedTitle.value !== original.value.title) {
    changes.title = trimmedTitle.value;
  }

  if (category.value !== original.value.category) {
    changes.categoryId = categoryOptionValueToId(category.value);
  }

  if (changes.title === undefined && changes.categoryId === undefined) {
    open.value = false;

    return;
  }

  emit("save", changes);
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Edit chat"
    :dismissible="!saving"
    :close="!saving"
  >
    <template #body>
      <form :id="formId" class="space-y-4" @submit.prevent="submit">
        <UAlert v-if="failure" :title="failure" color="error" role="alert" />
        <UFormField label="Title" name="title" :error="titleError">
          <UInput
            v-model="title"
            :disabled="saving"
            placeholder="Untitled chat"
            class="w-full"
            autofocus
          />
        </UFormField>
        <UFormField label="Category" name="category">
          <USelect
            v-model="category"
            :items="categoryOptions"
            :disabled="saving"
            class="w-full"
          />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <UButton
        color="neutral"
        variant="ghost"
        :disabled="saving"
        @click="open = false"
      >
        Cancel
      </UButton>
      <UButton
        type="submit"
        :form="formId"
        :loading="saving"
        :disabled="disabled || !!titleError"
      >
        Save
      </UButton>
    </template>
  </UModal>
</template>
