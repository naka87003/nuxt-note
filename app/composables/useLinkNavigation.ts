/**
 * For links whose successful navigation unmounts the calling component.
 * Loading stays active until unmount; avoid use in persistent layouts or
 * navigation that only changes the current page's query or hash.
 */
export function useLinkNavigation(to: string) {
  const pending = ref(false);

  async function navigate(event: MouseEvent) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();
    if (pending.value) return;
    pending.value = true;

    try {
      const failure = await navigateTo(to);

      // Routing can resolve before the destination's async setup finishes.
      // Keep loading until unmount; only reset on cancellation or failure.
      if (failure !== undefined) pending.value = false;
    } catch (error) {
      pending.value = false;
      throw error;
    }
  }

  return { pending, navigate };
}
