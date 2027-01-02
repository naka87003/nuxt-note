import type { ComputedRef, InjectionKey, Ref } from "vue";
import type { RouteLocationRaw } from "vue-router";

export const workspaceListNavigationKey: InjectionKey<{
  listId: string;
  collapsed: Ref<boolean>;
  backTo: ComputedRef<RouteLocationRaw>;
}> = Symbol("workspaceListNavigation");
