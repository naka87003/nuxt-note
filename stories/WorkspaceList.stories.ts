import type { Meta, StoryObj } from "@nuxtjs/storybook";
import { useNuxtData } from "#imports";
import { expect, userEvent, within } from "storybook/test";
import { watchEffect } from "vue";
import type { CategoriesResponse } from "#shared/types/workspace";
import { useWorkspace } from "~/composables/useWorkspace";
import WorkspaceList from "~/components/WorkspaceList.vue";

type ListArgs = InstanceType<typeof WorkspaceList>["$props"] & {
  search: string;
};

const meta = {
  title: "Workspace/List",
  component: WorkspaceList,
  args: {
    items: [],
    heading: "All notes",
    loading: false,
    failed: false,
    search: "",
    referenceDate: "2026-11-16T12:00:00",
  },
  render: (args) => ({
    components: { WorkspaceList },
    setup() {
      const { data: categories } = useNuxtData<CategoriesResponse>(
        "workspace-categories",
      );

      categories.value = {
        items: [
          {
            id: "development",
            name: "Development",
            _count: { notes: 4, chats: 0 },
          },
        ],
        totals: { notes: 5, chats: 0 },
        uncategorized: { notes: 1, chats: 0 },
      };
      const { state } = useWorkspace();
      watchEffect(() => {
        state.value.filter = "all";
        state.value.notes.search = args.search;
      });

      return { args };
    },
    template:
      '<div style="display: flex; height: 760px"><WorkspaceList :items="args.items" :heading="args.heading" :loading="args.loading" :failed="args.failed" :reference-date="args.referenceDate" /></div>',
  }),
} satisfies Meta<ListArgs>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithNotes: Story = {
  args: {
    items: [
      {
        id: "note-today",
        title: "Nuxt composables",
        preview:
          "Capture reusable application logic and keep your components focused.",
        categoryId: "development",
        updatedAt: "2026-11-16T06:00:00",
      },
      {
        id: "note-week",
        title:
          "A long note title that should wrap across lines without moving the date or category outside the card",
        preview:
          "A long preview to exercise wrapping on narrow screens. ".repeat(3),
        categoryId: "development",
        updatedAt: "2026-11-13T06:00:00",
      },
      {
        id: "note-this-month",
        title: "Earlier this month",
        preview: "Ideas to revisit from earlier in the current month.",
        categoryId: "development",
        updatedAt: "2026-11-08T06:00:00",
      },
      {
        id: "note-month",
        title: null,
        preview: "An untitled note without a category.",
        categoryId: null,
        updatedAt: "2026-10-20T06:00:00",
      },
      {
        id: "note-older",
        title: "Getting started",
        preview: "The first ideas in this workspace.",
        categoryId: "development",
        updatedAt: "2026-08-01T06:00:00",
      },
    ],
  },
};

export const Collapsed: Story = {
  args: WithNotes.args,
  parameters: { chromatic: { viewports: [1280] } },
  play: async ({ canvasElement }) => {
    const viewport = canvasElement.ownerDocument.defaultView;
    if (viewport?.matchMedia("(max-width: 767px)").matches) return;

    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Hide list" }));
    const showList = await canvas.findByRole("button", { name: "Show list" });
    await expect(showList).toBeVisible();
    showList.blur();
  },
};

export const Empty: Story = {};
export const Loading: Story = { args: { loading: true } };
export const LoadingWithPreviousItems: Story = {
  args: { ...WithNotes.args, loading: true },
};
export const Failed: Story = { args: { failed: true } };
export const NoSearchResults: Story = { args: { search: "missing note" } };
