import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { afterEach, expect, it, vi } from "vitest";
import LandingChatNoteDemo from "~/components/LandingChatNoteDemo.vue";

afterEach(() => vi.useRealTimers());

it.each([
  { destination: "TypeScript", initialCount: 6 },
  { destination: "Uncategorized", initialCount: 3 },
])(
  "increments All notes and $destination after saving a draft",
  async ({ destination, initialCount }) => {
    const wrapper = await mountSuspended(LandingChatNoteDemo, {
      global: {
        stubs: { LandingMarkdownContent: true, MarkdownContent: true },
      },
    });

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    const clickButton = (label: string) =>
      wrapper
        .findAll("button")
        .find((button) => button.text() === label)!
        .trigger("click");

    const count = (label: string) =>
      Number(
        wrapper
          .findAll(".sample-sidebar .category-link")
          .find((row) => row.text().startsWith(label))!
          .get("small")
          .text(),
      );

    await clickButton("Generate draft");
    await clickButton("Generate");
    await vi.advanceTimersByTimeAsync(2000);

    expect(count("All notes")).toBe(23);
    expect(count(destination)).toBe(initialCount);

    const select = wrapper.getComponent({ name: "USelect" });
    expect(select.props("items")).toContainEqual({
      label: destination,
      value: destination,
    });
    select.vm.$emit("update:modelValue", destination);
    await wrapper.get("form").trigger("submit");
    await vi.advanceTimersByTimeAsync(1000);
    await flushPromises();

    expect(wrapper.get(".demo-saved .demo-category").text()).toBe(destination);
    expect(count("All notes")).toBe(24);
    expect(count(destination)).toBe(initialCount + 1);
  },
);
