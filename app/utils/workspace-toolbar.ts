import type { ComputedRef, InjectionKey, Ref } from "vue";
import type { RouteLocationRaw } from "vue-router";

export const workspaceToolbarKey: InjectionKey<{
  listId: string;
  listCollapsed: Ref<boolean>;
  editing: ComputedRef<boolean>;
  backTo: ComputedRef<RouteLocationRaw>;
}> = Symbol("workspaceToolbar");
