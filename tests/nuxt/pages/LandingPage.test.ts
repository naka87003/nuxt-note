import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, expect, it, vi } from "vitest";
import { useRouter, useUserSession } from "#imports";
import LandingPage from "~/pages/index.vue";

const { navigateTo } = vi.hoisted(() => ({ navigateTo: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateTo);

beforeEach(() => {
  navigateTo.mockReset().mockResolvedValue(undefined);
  useUserSession().session.value = {
    id: "test-session",
    user: {
      id: "owner",
      githubLogin: "fixture",
      name: "Fixture",
      avatarUrl: "",
    },
  };
});

async function mountLanding() {
  return mountSuspended(LandingPage, {
    route: "/",
    attachTo: document.body,
    global: {
      stubs: {
        AppBrand: true,
        UIcon: true,
      },
    },
  });
}

it("redirects signed-in visitors without adding a history entry", async () => {
  await mountLanding();

  expect(navigateTo).toHaveBeenCalledExactlyOnceWith("/notes", {
    replace: true,
  });
});

it("starts GitHub sign-in directly and allows retry after going back", async () => {
  useUserSession().session.value = {};
  const wrapper = await mountLanding();
  const button = wrapper.get("main button");

  expect(navigateTo).not.toHaveBeenCalled();
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(button.text()).toBe("Sign in with GitHub");
  await button.trigger("click");
  await flushPromises();
  expect(navigateTo).toHaveBeenCalledExactlyOnceWith("/auth/github", {
    external: true,
  });
  expect(button.find(".animate-spin").exists()).toBe(true);

  window.dispatchEvent(new Event("pageshow"));
  await flushPromises();
  expect(button.find(".animate-spin").exists()).toBe(false);
  await button.trigger("click");
  expect(navigateTo).toHaveBeenCalledTimes(2);
});

it("shows GitHub errors alongside the sign-in button", async () => {
  useUserSession().session.value = {};
  const wrapper = await mountLanding();
  await useRouter().push("/?error=github#login");
  await flushPromises();

  const login = wrapper.get("#login");
  expect(login.get('[role="alert"]').text()).toContain(
    "GitHub sign-in could not be completed.",
  );
  expect(login.get("button").text()).toBe("Sign in with GitHub");
});
