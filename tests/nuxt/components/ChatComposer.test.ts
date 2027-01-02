import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it } from "vitest";
import ChatComposer from "~/components/ChatComposer.vue";
import { INPUT_LIMITS } from "#shared/utils/input-limits";

describe("ChatComposer", () => {
  it("focuses after the prefilled link so the user can append a question", async () => {
    const link = "https://example.com/notes/note-1\n\n";

    const wrapper = await mountSuspended(ChatComposer, {
      props: { modelValue: link, autofocus: true },
      attachTo: document.body,
    });

    const input = wrapper.get("textarea").element;
    expect(document.activeElement).toBe(input);
    expect(input.selectionStart).toBe(link.length);
    expect(input.selectionEnd).toBe(link.length);
    expect(wrapper.emitted("send")).toBeUndefined();
  });

  it("updates the draft and sends with Enter or the submit button", async () => {
    const wrapper = await mountSuspended(ChatComposer);
    const input = wrapper.get("textarea");
    await input.setValue("Hello");
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual(["Hello"]);
    await input.trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("send")).toHaveLength(1);
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("send")).toHaveLength(2);
  });

  it("caps the textarea rows as the draft grows and shrinks after clearing", async () => {
    const wrapper = await mountSuspended(ChatComposer, {
      attachTo: document.body,
    });

    const input = wrapper.get("textarea");
    input.element.style.lineHeight = "20px";
    input.element.style.padding = "0px";
    Object.defineProperty(input.element, "scrollHeight", {
      get: () => (input.element.value ? 240 : 20),
    });

    await input.setValue("A long message");
    expect(input.attributes("rows")).toBe("7");

    await input.setValue("");
    expect(input.attributes("rows")).toBe("1");
  });

  it.each([
    { shiftKey: true, isComposing: false },
    { shiftKey: false, isComposing: true },
  ])(
    "does not send on Shift+Enter or an IME confirmation: %j",
    async (event) => {
      const wrapper = await mountSuspended(ChatComposer, {
        props: { modelValue: "日本語" },
      });

      await wrapper
        .get("textarea")
        .trigger("keydown", { key: "Enter", ...event });
      expect(wrapper.emitted("send")).toBeUndefined();
    },
  );

  it.each([
    { modelValue: "   " },
    { modelValue: "Hello", busy: true },
    { modelValue: "Hello", disabled: true },
    { modelValue: "x".repeat(INPUT_LIMITS.chatMessage + 1) },
  ])("blocks invalid or unavailable submissions: %j", async (props) => {
    const wrapper = await mountSuspended(ChatComposer, { props });
    expect(wrapper.get("button").attributes("disabled")).toBeDefined();
    await wrapper.get("form").trigger("submit");
    await wrapper.get("textarea").trigger("keydown", { key: "Enter" });
    expect(wrapper.emitted("send")).toBeUndefined();
  });

  it("allows a draft at the character limit", async () => {
    const wrapper = await mountSuspended(ChatComposer, {
      props: { modelValue: "x".repeat(INPUT_LIMITS.chatMessage) },
    });

    expect(wrapper.get("button").attributes("disabled")).toBeUndefined();
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("send")).toHaveLength(1);
  });

  it("allows stopping with an empty draft while sending is disabled", async () => {
    const wrapper = await mountSuspended(ChatComposer, {
      props: { busy: true, disabled: true, canStop: true },
    });

    const stop = wrapper.get('[aria-label="Stop response"]');
    expect(stop.attributes("type")).toBe("button");
    expect(stop.attributes("disabled")).toBeUndefined();
    await stop.trigger("click");
    expect(wrapper.emitted("stop")).toHaveLength(1);
    expect(wrapper.emitted("send")).toBeUndefined();

    await wrapper.setProps({ canStop: false, stopping: true });
    expect(stop.attributes("disabled")).toBeDefined();
    await stop.trigger("click");
    expect(wrapper.emitted("stop")).toHaveLength(1);

    await wrapper.setProps({ stopping: false, busy: false, disabled: false });
    expect(wrapper.find('[aria-label="Stop response"]').exists()).toBe(false);
    expect(wrapper.find('[aria-label="Send message"]').exists()).toBe(true);
  });
});
