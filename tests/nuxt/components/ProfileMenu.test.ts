import {
  mockNuxtImport,
  mountSuspended,
  registerEndpoint,
} from "@nuxt/test-utils/runtime";
import { DOMWrapper } from "@vue/test-utils";
import { expect, it, vi } from "vitest";
import ProfileMenu from "~/components/ProfileMenu.vue";
import { useWorkspace } from "~/composables/useWorkspace";
import { mountComposable } from "../helpers/mount-composable";

const navigateTo = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigateTo);

async function openProfileMenu() {
  const wrapper = await mountSuspended(ProfileMenu, {
    attachTo: document.body,
    global: { stubs: { UIcon: true } },
  });

  const page = new DOMWrapper(document.body);
  await wrapper.get('[aria-label="Open profile menu"]').trigger("keydown", {
    key: "Enter",
  });

  await vi.waitFor(() => page.get('[role="menu"]'));

  return page;
}

it("previews, selects and resets colors in the theme dialog", async () => {
  const page = await openProfileMenu();
  const items = page.findAll('[role="menuitem"]');
  expect(items.map((item) => item.text())).toEqual([
    "Theme",
    "Agent access",
    "Sign out",
  ]);
  await items[0]!.trigger("click");

  const dialog = await vi.waitFor(() => page.get('[role="dialog"]'));
  const color = (label: string) => dialog.get(`[aria-label="${label}"]`);

  for (const label of ["Accent color: blue", "Neutral color: stone"]) {
    const button = color(label);
    const preview = button.classes().find((c) => c.startsWith("preview-"));

    await vi.waitFor(() =>
      expect(document.head.textContent).toContain(
        `:root:has(.${preview}:hover)`,
      ),
    );
    await button.trigger("pointerenter");
    expect(button.attributes("aria-pressed")).toBe("false");
    await button.trigger("click");
    expect(button.attributes("aria-pressed")).toBe("true");
  }

  await dialog
    .findAll("button")
    .find((button) => button.text() === "Reset to default")!
    .trigger("click");
  expect(color("Accent color: green").attributes("aria-pressed")).toBe("true");
  expect(color("Neutral color: gray").attributes("aria-pressed")).toBe("true");
});

it("resets the workspace while the previous screen is still mounted after sign-out", async () => {
  const clear = vi.fn(() => ({}));
  registerEndpoint("/api/_auth/session", { method: "DELETE", handler: clear });
  const { result: workspace } = await mountComposable(() => useWorkspace());
  workspace.state.value.filter = "nuxt";
  workspace.state.value.search = "private search";

  const page = await openProfileMenu();
  await page
    .findAll('[role="menuitem"]')
    .find((item) => item.text() === "Sign out")!
    .trigger("click");
  await vi.waitFor(() => expect(navigateTo).toHaveBeenCalledWith("/"));

  expect(clear).toHaveBeenCalledOnce();
  expect(workspace.filter.value).toBe("all");
  expect(workspace.state.value.search).toBe("");
});
