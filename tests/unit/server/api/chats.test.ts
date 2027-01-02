import { mockPrisma } from "~~/tests/helpers/prisma-mock";
import { beforeEach, describe, expect, it, vi } from "vitest";
import chats from "~~/server/api/chats/index.get";
import readChat from "~~/server/api/chats/[id].get";
import assignChat from "~~/server/api/chats/[id].patch";
import removeChat from "~~/server/api/chats/[id].delete";
import { readOwnedChat, readOwnedChatPage } from "~~/server/utils/chat-reads";

const mocks = vi.hoisted(() => {
  const model = () => ({
    findMany: vi.fn(),
    findFirst: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    deleteMany: vi.fn(),
    count: vi.fn(),
  });

  return {
    $transaction: vi.fn(),
    message: model(),
    category: model(),
    note: model(),
    chat: model(),
    session: vi.fn(),
    body: vi.fn(),
    param: vi.fn(),
    query: vi.fn(),
    status: vi.fn(),
  };
});

vi.mock("~~/server/utils/prisma", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/prisma")>()),
  getPrisma: () => mockPrisma(mocks),
}));
vi.mock("nuxt/server", () => ({
  createError: (details: object) => Object.assign(new Error(), details),
}));
vi.hoisted(() => {
  vi.stubGlobal("defineEventHandler", (handler: unknown) => handler);
  vi.stubGlobal("requireUserSession", mocks.session);
  vi.stubGlobal("readBody", mocks.body);
  vi.stubGlobal("getRouterParam", mocks.param);
  vi.stubGlobal("getQuery", mocks.query);
  vi.stubGlobal("setResponseStatus", mocks.status);
});
const owner = "11111111-1111-4111-8111-111111111111";
const other = "22222222-2222-4222-8222-222222222222";
const event = {} as Parameters<typeof chats>[0];
beforeEach(() => {
  vi.resetAllMocks();
  mocks.$transaction.mockImplementation((fn) => fn(mocks));
  mocks.session.mockResolvedValue({ user: { id: owner } });
  mocks.body.mockResolvedValue({});
  mocks.query.mockReturnValue({});
  mocks.chat.findMany.mockResolvedValue([]);
  mocks.param.mockReturnValue("item");
  mocks.chat.updateMany.mockResolvedValue({ count: 0 });
  mocks.chat.update.mockResolvedValue({ id: "item", categoryId: null });
  mocks.chat.deleteMany.mockResolvedValue({ count: 1 });
});
const handlers = [chats, readChat, assignChat, removeChat];
describe.each([
  ["browser", () => readOwnedChat(owner, "item")],
  [
    "tool",
    () => readOwnedChatPage(owner, { id: "item", limit: 20, offset: 0 }),
  ],
] as const)("%s chat message status validation", (_, read) => {
  it.each(["completed", "generating", "stopped", "failed"])(
    "preserves a valid %s status",
    async (status) => {
      mocks.chat.findFirst.mockResolvedValue({
        id: "item",
        messages: [{ status }],
      });
      expect((await read()).messages).toEqual([{ status }]);
    },
  );

  it("rejects an unknown database status", async () => {
    mocks.chat.findFirst.mockResolvedValue({
      id: "item",
      messages: [{ status: "streaming" }],
    });
    await expect(read()).rejects.toThrow();
  });
});

describe("Chat API authentication", () => {
  it.each(handlers)(
    "rejects unauthenticated requests before data access",
    async (handler) => {
      mocks.session.mockRejectedValue(
        Object.assign(new Error(), { statusCode: 401 }),
      );
      await expect(handler(event)).rejects.toMatchObject({ statusCode: 401 });

      for (const model of [mocks.category, mocks.note, mocks.chat]) {
        for (const method of Object.values(model)) {
          expect(method).not.toHaveBeenCalled();
        }
      }

      expect(mocks.body).not.toHaveBeenCalled();
    },
  );
});
describe("chat ownership and category assignment", () => {
  it.each([
    null,
    [],
    {},
    { categoryId: "" },
    { categoryId: 42 },
    { categoryId: [] },
  ])(
    "rejects invalid category changes before looking up a category: %j",
    async (body) => {
      mocks.chat.findFirst.mockResolvedValue({ id: "item" });
      mocks.body.mockResolvedValue(body);
      await expect(assignChat(event)).rejects.toMatchObject({
        statusCode: 400,
        statusMessage: "Invalid category",
      });
      expect(mocks.category.findFirst).not.toHaveBeenCalled();
      expect(mocks.chat.update).not.toHaveBeenCalled();
    },
  );

  it("returns a preview from the first user message without exposing messages", async () => {
    mocks.chat.findMany.mockResolvedValue([
      {
        id: "chat",
        title: "Question",
        messages: [{ content: "How does **Nuxt** work?" }],
      },
      { id: "empty", title: null, messages: [] },
    ]);
    await expect(chats(event)).resolves.toEqual({
      items: [
        { id: "chat", title: "Question", preview: "How does Nuxt work?" },
        { id: "empty", title: null, preview: "" },
      ],
      nextOffset: null,
    });
    expect(mocks.chat.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 21,
        skip: 0,
        select: expect.objectContaining({
          messages: {
            where: { role: "user" },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: 1,
            select: { content: true },
          },
        }),
      }),
    );
  });

  it("returns the last page of chats using the default limit", async () => {
    mocks.query.mockReturnValue({ offset: "20" });
    mocks.chat.findMany.mockResolvedValue([
      { id: "chat-21", title: "Chat", messages: [] },
    ]);

    await expect(chats(event)).resolves.toEqual({
      items: [{ id: "chat-21", title: "Chat", preview: "" }],
      nextOffset: null,
    });
    expect(mocks.chat.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: owner },
        take: 21,
        skip: 20,
      }),
    );
  });

  it("does not return another owner's chat or messages", async () => {
    mocks.chat.findFirst.mockImplementation(({ where }) =>
      where.userId === other
        ? { id: "item", messages: [{ content: "secret" }] }
        : null,
    );
    await expect(readChat(event)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.chat.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "item", userId: owner } }),
    );
  });

  it("validates chat ownership before checking a category", async () => {
    mocks.chat.findFirst.mockResolvedValue(null);
    await expect(assignChat(event)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.category.findFirst).not.toHaveBeenCalled();
    expect(mocks.chat.update).not.toHaveBeenCalled();
  });

  it("rejects reassignment to another owner's category", async () => {
    mocks.chat.findFirst.mockResolvedValue({ id: "item" });
    mocks.body.mockResolvedValue({ categoryId: "foreign" });
    mocks.category.findFirst.mockResolvedValue(null);
    await expect(assignChat(event)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.category.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "foreign", userId: owner } }),
    );
    expect(mocks.chat.update).not.toHaveBeenCalled();
  });

  it.each([null, "owned"])(
    "changes only categoryId to %j",
    async (categoryId) => {
      mocks.chat.findFirst.mockResolvedValue({ id: "item" });
      mocks.category.findFirst.mockResolvedValue({ id: "owned" });
      mocks.body.mockResolvedValue({
        categoryId,
        userId: other,
        messages: [],
      });
      await assignChat(event);
      expect(mocks.chat.update).toHaveBeenCalledWith({
        where: { id: "item", userId: owner },
        data: { categoryId },
        select: { id: true, title: true, categoryId: true, updatedAt: true },
      });
    },
  );

  it.each([{}, { categoryId: null }])(
    "saves a trimmed title with the supplied category fields: %j",
    async (category) => {
      mocks.chat.findFirst.mockResolvedValue({ id: "item" });
      mocks.body.mockResolvedValue({ title: "  Renamed chat  ", ...category });

      await assignChat(event);

      expect(mocks.chat.update).toHaveBeenCalledExactlyOnceWith({
        where: { id: "item", userId: owner },
        data: { title: "Renamed chat", ...category },
        select: { id: true, title: true, categoryId: true, updatedAt: true },
      });
    },
  );

  it.each([" ", "🙂".repeat(81)])(
    "rejects an invalid title before changing the chat category: %j",
    async (title) => {
      mocks.chat.findFirst.mockResolvedValue({ id: "item" });
      mocks.body.mockResolvedValue({ title, categoryId: null });

      await expect(assignChat(event)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(mocks.chat.update).not.toHaveBeenCalled();
    },
  );

  it("preserves browser deletion without a version or a request body", async () => {
    expect(await removeChat(event)).toBeUndefined();
    expect(mocks.status).toHaveBeenCalledWith(event, 204);
    expect(mocks.chat.deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: "item", userId: owner },
    });
    expect(mocks.chat.findFirst).not.toHaveBeenCalled();
    expect(mocks.body).not.toHaveBeenCalled();
  });

  it("hides foreign chats on deletion", async () => {
    mocks.chat.deleteMany.mockResolvedValue({ count: 0 });
    await expect(removeChat(event)).rejects.toMatchObject({ statusCode: 404 });
    expect(mocks.chat.deleteMany).toHaveBeenCalledWith({
      where: { id: "item", userId: owner },
    });
  });

  it("lists only the owner's filtered conversation history", async () => {
    mocks.query.mockReturnValue({ category: "owned", q: "50%_" });
    await chats(event);
    expect(mocks.chat.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: owner,
          categoryId: "owned",
          OR: [
            { title: { contains: "50\\%\\_", mode: "insensitive" } },
            {
              messages: {
                some: {
                  content: { contains: "50\\%\\_", mode: "insensitive" },
                },
              },
            },
          ],
        },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      }),
    );
  });
});
