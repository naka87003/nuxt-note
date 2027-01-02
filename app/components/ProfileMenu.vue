<script setup lang="ts">
const { confirmEdits } = useWorkspace();
const { user, clear } = useUserSession();

const themeOpen = ref(false);

const items = computed(() => [
  { label: user.value?.name ?? "GitHub user", type: "label" as const },
  { type: "separator" as const },
  {
    label: "Theme",
    icon: "i-lucide-palette",
    onSelect: () => {
      themeOpen.value = true;
    },
  },
  {
    label: "Agent access",
    icon: "i-lucide-key-round",
    to: "/settings/agent-access",
  },
  { type: "separator" as const },
  { label: "Sign out", icon: "i-lucide-log-out", onSelect: signOut },
]);

async function signOut() {
  if (!(await confirmEdits())) return;
  await clear();
  clearNuxtData();
  await navigateTo("/");
  clearNuxtState("workspace", { reset: true });
}
</script>

<template>
  <UDropdownMenu :items="items">
    <UButton
      type="button"
      color="neutral"
      variant="ghost"
      class="min-h-11 min-w-11 justify-center p-0"
      aria-label="Open profile menu"
    >
      <UAvatar
        :src="user?.avatarUrl"
        :alt="user?.name ?? 'GitHub user'"
        size="sm"
      />
    </UButton>
  </UDropdownMenu>

  <UModal
    v-model:open="themeOpen"
    title="Theme"
    class="max-w-sm"
    :ui="{ overlay: 'bg-black/25 backdrop-blur-none' }"
  >
    <template #body>
      <ThemePicker />
    </template>
  </UModal>
</template>
