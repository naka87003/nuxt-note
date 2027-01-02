import { DOMWrapper, type VueWrapper } from "@vue/test-utils";
import { vi } from "vitest";

export async function openWorkspaceActions(wrapper: VueWrapper) {
  await wrapper
    .get('.workspace-content-header button[aria-haspopup="menu"]')
    .trigger("keydown", { key: "Enter" });

  const page = new DOMWrapper(document.body);

  return await vi.waitFor(() => page.get('[role="menu"]'));
}

export function workspaceAction(
  menu: Pick<DOMWrapper<Element>, "findAll">,
  label: string,
) {
  const item = menu
    .findAll('[role="menuitem"]')
    .find((entry) => entry.text() === label);

  if (!item) throw new Error(`Missing workspace action: ${label}`);

  return item;
}

export async function selectWorkspaceAction(
  wrapper: VueWrapper,
  label: string,
) {
  const menu = await openWorkspaceActions(wrapper);
  await workspaceAction(menu, label).trigger("click");
}
