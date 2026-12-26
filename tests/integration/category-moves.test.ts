import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createPrisma, getPrisma } from "~~/server/utils/prisma";
import {
  moveOwnedCategoryNotes,
  updateOwnedNoteTitle,
} from "~~/server/utils/note-writes";
import {
  moveOwnedCategoryChats,
  updateOwnedChatTitle,
  deleteOwnedChat,
} from "~~/server/utils/chat-writes";
import { mergeOwnedCategories } from "~~/server/utils/category-merges";
import { saveGeneration } from "~~/server/utils/chat-generation";

vi.mock("~~/server/utils/prisma", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/prisma")>()),
  getPrisma: vi.fn(),
}));
vi.mock("nuxt/server", () => ({
  createError: (details: object) => Object.assign(new Error(), details),
}));

// Explicit integration suite; never reads .env or uses the application's DB URL.
const connectionString = process.env.NUXT_NOTE_MOVE_TEST_DATABASE_URL;

if (!connectionString) {
  throw new Error(
    "NUXT_NOTE_MOVE_TEST_DATABASE_URL is required for the integration suite.",
  );
}

const databaseUrl = new URL(connectionString);

if (
  databaseUrl.hostname !== "127.0.0.1" ||
  !databaseUrl.pathname.startsWith("/nuxt_note_move_test")
) {
  throw new Error("Use a disposable local nuxt_note_move_test database");
}

describe("bulk category moves in PostgreSQL", () => {
  let db: ReturnType<typeof createPrisma>;
  const owner = randomUUID();
  const other = randomUUID();
  const source = randomUUID();
  const target = randomUUID();
  const foreign = randomUUID();
  const noteId = randomUUID();
  const chatId = randomUUID();
  const uncategorized = randomUUID();
  const applicationName = `bulk-move-test-${randomUUID()}`;
  const version = new Date("2100-01-01T00:00:00.000Z");

  beforeAll(() => {
    databaseUrl.searchParams.set("application_name", applicationName);
    db = createPrisma(databaseUrl.href);
    vi.mocked(getPrisma).mockReturnValue(db);
  });

  beforeEach(async () => {
    await db.orm.public.User.createAll(
      [owner, other].map((id) => ({
        id,
        githubId: id,
        githubLogin: id,
        name: "Test",
      })),
    );
    await db.orm.public.Category.createAll([
      { id: source, userId: owner, name: "Source", nameKey: "source" },
      { id: target, userId: owner, name: "Target", nameKey: "target" },
      { id: foreign, userId: other, name: "Foreign", nameKey: "foreign" },
    ]);
    await db.orm.public.Note.createAll([
      {
        id: noteId,
        userId: owner,
        categoryId: source,
        title: "Original title",
        markdown: "# Original",
        updatedAt: version,
      },
      {
        userId: owner,
        categoryId: target,
        title: "Target note",
        markdown: "Target",
        updatedAt: version,
      },
      {
        id: uncategorized,
        userId: owner,
        categoryId: null,
        title: "Uncategorized",
        markdown: "Uncategorized",
        updatedAt: version,
      },
      {
        userId: other,
        categoryId: source,
        title: "Other owner",
        markdown: "Secret",
        updatedAt: version,
      },
    ]);
    await db.orm.public.Chat.create({
      id: chatId,
      userId: owner,
      categoryId: source,
      title: "Keep this Chat",
      updatedAt: version,
      generationId: "attempt",
      generationStartedAt: version,
      messages: (messages) =>
        messages.create([
          { role: "user", content: "Original question" },
          {
            role: "assistant",
            content: "Partial answer",
            status: "generating",
          },
        ]),
    });
  });
  afterEach(async () => {
    await db.orm.public.User.where((row) =>
      row.id.in([owner, other]),
    ).deleteAndCount();
  });
  afterAll(async () => {
    if (db) await db.close();
  });

  it("merges Notes and Chats, deletes only the source, and preserves content and active generation", async () => {
    // Remove the deliberately invalid cross-owner assignment from the move fixture.
    await db.orm.public.Note.where({
      userId: other,
      categoryId: source,
    }).deleteAndCount();

    const beforeNote = await db.orm.public.Note.where({
      id: noteId,
    }).firstOrThrow();

    const beforeChat = await db.orm.public.Chat.where({ id: chatId })
      .include("messages", (relation) =>
        relation.orderBy((row) => row.id.asc()),
      )
      .firstOrThrow();

    const beforeTarget = await db.orm.public.Category.where({
      id: target,
    }).firstOrThrow();

    const untouched = await db.orm.public.Note.where((row) =>
      row.id.neq(noteId),
    )
      .orderBy((row) => row.id.asc())
      .all();

    expect(
      await mergeOwnedCategories(
        owner,
        { sourceCategoryId: source, targetCategoryId: target },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: source,
      targetCategoryId: target,
      movedNoteCount: 1,
      movedChatCount: 1,
      currentChatMoved: true,
    });
    expect(
      await db.orm.public.Category.where({ id: source }).first(),
    ).toBeNull();
    expect(await db.orm.public.Category.where({ id: target }).first()).toEqual(
      beforeTarget,
    );
    expect(
      await db.orm.public.Note.where({ id: noteId }).firstOrThrow(),
    ).toEqual({
      ...beforeNote,
      categoryId: target,
      updatedAt: new Date(version.getTime() + 1),
    });
    expect(
      await db.orm.public.Chat.where({ id: chatId })
        .include("messages", (relation) =>
          relation.orderBy((row) => row.id.asc()),
        )
        .firstOrThrow(),
    ).toEqual({
      ...beforeChat,
      categoryId: target,
      updatedAt: new Date(version.getTime() + 1),
    });
    expect(
      await db.orm.public.Note.where((row) => row.id.neq(noteId))
        .orderBy((row) => row.id.asc())
        .all(),
    ).toEqual(untouched);
    await expect(
      updateOwnedNoteTitle(owner, {
        id: noteId,
        title: "Stale title",
        updatedAt: version.toISOString(),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      updateOwnedChatTitle(owner, {
        id: chatId,
        title: "Stale title",
        updatedAt: version.toISOString(),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const reply = beforeChat.messages.find(
      (message) => message.role === "assistant",
    );

    if (!reply) throw new Error("Missing fixture reply");
    expect(
      await saveGeneration(
        owner,
        chatId,
        "attempt",
        reply.id,
        "Continued answer",
        "generating",
      ),
    ).toBe(true);
    expect(
      await db.orm.public.Chat.where({ id: chatId }).firstOrThrow(),
    ).toMatchObject({ categoryId: target, generationId: "attempt" });
  });

  it("deletes an empty source without changing the current Chat or existing content", async () => {
    const empty = await db.orm.public.Category.create({
      userId: owner,
      name: "Empty",
      nameKey: "empty",
    });

    expect(
      await mergeOwnedCategories(
        owner,
        { sourceCategoryId: empty.id, targetCategoryId: target },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: empty.id,
      targetCategoryId: target,
      movedNoteCount: 0,
      movedChatCount: 0,
      currentChatMoved: false,
    });
    expect(
      await db.orm.public.Category.where({ id: empty.id }).first(),
    ).toBeNull();
    expect(
      await db.orm.public.Note.where({ id: noteId }).firstOrThrow(),
    ).toMatchObject({ categoryId: source, updatedAt: version });
    expect(
      await db.orm.public.Chat.where({ id: chatId }).firstOrThrow(),
    ).toMatchObject({ categoryId: source, updatedAt: version });
  });

  it("rolls back both moves if any assignment remains at deletion, preserving other owners", async () => {
    const notes = await db.orm.public.Note.orderBy((row) => row.id.asc()).all();

    const chats = await db.orm.public.Chat.orderBy((row) => row.id.asc()).all();

    const categories = await db.orm.public.Category.orderBy((row) =>
      row.id.asc(),
    ).all();

    // The move fixture intentionally includes another owner's Note linked to the source.
    await expect(
      mergeOwnedCategories(
        owner,
        { sourceCategoryId: source, targetCategoryId: target },
        chatId,
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(
      await db.orm.public.Note.orderBy((row) => row.id.asc()).all(),
    ).toEqual(notes);
    expect(
      await db.orm.public.Chat.orderBy((row) => row.id.asc()).all(),
    ).toEqual(chats);
    expect(
      await db.orm.public.Category.orderBy((row) => row.id.asc()).all(),
    ).toEqual(categories);
  });

  it.each(["source", "target", "missing"])(
    "rejects merges with foreign or missing Categories (%s)",
    async (kind) => {
      const notes = await db.orm.public.Note.orderBy((row) =>
        row.id.asc(),
      ).all();

      const chats = await db.orm.public.Chat.orderBy((row) =>
        row.id.asc(),
      ).all();

      await expect(
        mergeOwnedCategories(owner, {
          sourceCategoryId: kind === "source" ? foreign : source,
          targetCategoryId:
            kind === "target"
              ? foreign
              : kind === "missing"
                ? randomUUID()
                : target,
        }),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(
        await db.orm.public.Note.orderBy((row) => row.id.asc()).all(),
      ).toEqual(notes);
      expect(
        await db.orm.public.Chat.orderBy((row) => row.id.asc()).all(),
      ).toEqual(chats);
      expect(
        (
          await db.orm.public.Category.where({ userId: owner }).aggregate(
            (row) => ({ count: row.count() }),
          )
        ).count,
      ).toBe(2);
    },
  );

  it("blocks new assignments to the source during a merge instead of silently uncategorizing them", async () => {
    await db.orm.public.Note.where({
      userId: other,
      categoryId: source,
    }).deleteAndCount();
    const locked = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();

    const holding = db.transaction(async (tx) => {
      await tx.orm.public.Note.where({ id: noteId })
        .select("id")
        .forUpdate()
        .firstOrThrow();
      locked.resolve(undefined);
      await release.promise;
    });

    await locked.promise;

    const merging = mergeOwnedCategories(
      owner,
      { sourceCategoryId: source, targetCategoryId: target },
      chatId,
    );

    let inserting: Promise<unknown> | undefined;

    try {
      await vi.waitFor(
        async () => {
          const [activity] = await db.query(
            db.raw.sql`
          SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = ${applicationName}
            AND wait_event_type = 'Lock' AND query LIKE '%UPDATE "Note"%') AS waiting
        `
              .returnsRow({ waiting: "pg/bool@1" })
              .build(),
          );

          expect(activity?.waiting).toBe(true);
        },
        { timeout: 2000, interval: 25 },
      );
      inserting = db.orm.public.Note.create({
        userId: owner,
        categoryId: source,
        title: "Concurrent Note",
      }).then(
        () => ({ created: true }),
        (error: unknown) => error,
      );
      await vi.waitFor(
        async () => {
          const [activity] = await db.query(
            db.raw.sql`
          SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE application_name = ${applicationName}
            AND wait_event_type = 'Lock' AND query LIKE '%INSERT INTO%Note%') AS waiting
        `
              .returnsRow({ waiting: "pg/bool@1" })
              .build(),
          );

          expect(activity?.waiting).toBe(true);
        },
        { timeout: 2000, interval: 25 },
      );
    } finally {
      release.resolve(undefined);
      await holding;
      await merging;
    }

    expect(await merging).toMatchObject({
      movedNoteCount: 1,
      movedChatCount: 1,
      currentChatMoved: true,
    });
    expect(await inserting).toMatchObject({
      sqlState: "23503",
      constraint: "Note_categoryId_fkey",
    });
    expect(
      (
        await db.orm.public.Note.where({ title: "Concurrent Note" }).aggregate(
          (row) => ({ count: row.count() }),
        )
      ).count,
    ).toBe(0);
    expect(
      await db.orm.public.Category.where({ id: source }).first(),
    ).toBeNull();
  });

  it("moves only owned Chats, preserving messages, generation state, Notes, and Categories", async () => {
    const otherChat = await db.orm.public.Chat.create({
      userId: other,
      categoryId: source,
      title: "Other owner's Chat",
    });

    const before = await db.orm.public.Chat.where({ id: chatId })
      .include("messages", (relation) =>
        relation.orderBy((row) => row.id.asc()),
      )
      .firstOrThrow();

    const notes = await db.orm.public.Note.orderBy((row) => row.id.asc()).all();
    expect(
      await moveOwnedCategoryChats(
        owner,
        { sourceCategoryId: source, targetCategoryId: target },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: source,
      targetCategoryId: target,
      movedCount: 1,
      currentChatMoved: true,
    });
    expect(
      await db.orm.public.Chat.where({ id: chatId })
        .include("messages", (relation) =>
          relation.orderBy((row) => row.id.asc()),
        )
        .firstOrThrow(),
    ).toEqual({
      ...before,
      categoryId: target,
      updatedAt: new Date(version.getTime() + 1),
    });
    expect(
      await db.orm.public.Chat.where({ id: otherChat.id }).firstOrThrow(),
    ).toMatchObject({ categoryId: source, title: "Other owner's Chat" });
    expect(
      await db.orm.public.Note.orderBy((row) => row.id.asc()).all(),
    ).toEqual(notes);
    expect(
      (
        await db.orm.public.Category.where({ userId: owner }).aggregate(
          (row) => ({ count: row.count() }),
        )
      ).count,
    ).toBe(2);
    await expect(
      updateOwnedChatTitle(owner, {
        id: chatId,
        title: "Stale title",
        updatedAt: version.toISOString(),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      deleteOwnedChat(owner, chatId, { updatedAt: version.toISOString() }),
    ).rejects.toMatchObject({ statusCode: 409 });

    const reply = before.messages.find(
      (message) => message.role === "assistant",
    );

    if (!reply) throw new Error("Missing fixture reply");
    expect(
      await saveGeneration(
        owner,
        chatId,
        "attempt",
        reply.id,
        "Continued answer",
        "generating",
      ),
    ).toBe(true);
    expect(
      await db.orm.public.Chat.where({ id: chatId }).firstOrThrow(),
    ).toMatchObject({ categoryId: target, generationId: "attempt" });
    expect(
      await db.orm.public.Message.where({ id: reply.id }).firstOrThrow(),
    ).toMatchObject({ content: "Continued answer", status: "generating" });
  });

  it("handles Uncategorized Chats and identifies whether the current Chat actually moved", async () => {
    const uncategorizedChat = await db.orm.public.Chat.create({
      userId: owner,
      title: "Uncategorized Chat",
      updatedAt: version,
    });

    expect(
      await moveOwnedCategoryChats(
        owner,
        { sourceCategoryId: null, targetCategoryId: target },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: null,
      targetCategoryId: target,
      movedCount: 1,
      currentChatMoved: false,
    });
    expect(
      await moveOwnedCategoryChats(
        owner,
        { sourceCategoryId: source, targetCategoryId: null },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: source,
      targetCategoryId: null,
      movedCount: 1,
      currentChatMoved: true,
    });
    expect(
      await db.orm.public.Chat.where({
        id: uncategorizedChat.id,
      }).firstOrThrow(),
    ).toMatchObject({
      categoryId: target,
      updatedAt: new Date(version.getTime() + 1),
    });
    expect(
      await moveOwnedCategoryChats(
        owner,
        { sourceCategoryId: source, targetCategoryId: target },
        chatId,
      ),
    ).toEqual({
      sourceCategoryId: source,
      targetCategoryId: target,
      movedCount: 0,
      currentChatMoved: false,
    });
  });

  it.each(["source", "target", "missing"])(
    "does not change Chats when a Category is foreign or missing: %s",
    async (kind) => {
      const before = await db.orm.public.Chat.orderBy((row) =>
        row.id.asc(),
      ).all();

      await expect(
        moveOwnedCategoryChats(
          owner,
          {
            sourceCategoryId: kind === "source" ? foreign : source,
            targetCategoryId:
              kind === "target"
                ? foreign
                : kind === "missing"
                  ? randomUUID()
                  : target,
          },
          chatId,
        ),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(
        await db.orm.public.Chat.orderBy((row) => row.id.asc()).all(),
      ).toEqual(before);
    },
  );

  it("does not pull back a Chat concurrently moved out of the source", async () => {
    const locked = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();

    const concurrentMove = db.transaction(async (tx) => {
      await tx.orm.public.Chat.where({ id: chatId }).updateFirst({
        categoryId: null,
      });
      locked.resolve(undefined);
      await release.promise;
    });

    await locked.promise;

    const bulkMove = moveOwnedCategoryChats(
      owner,
      { sourceCategoryId: source, targetCategoryId: target },
      chatId,
    );

    try {
      await vi.waitFor(
        async () => {
          const [activity] = await db.query(
            db.raw.sql`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity WHERE application_name = ${applicationName}
              AND wait_event_type = 'Lock' AND query LIKE '%UPDATE "Chat"%'
          ) AS waiting
        `
              .returnsRow({ waiting: "pg/bool@1" })
              .build(),
          );

          expect(activity?.waiting).toBe(true);
        },
        { timeout: 2000, interval: 25 },
      );
    } finally {
      release.resolve(undefined);
      await concurrentMove;
      await bulkMove;
    }

    expect(await bulkMove).toMatchObject({
      movedCount: 0,
      currentChatMoved: false,
    });
    expect(
      await db.orm.public.Chat.where({ id: chatId }).firstOrThrow(),
    ).toMatchObject({ categoryId: null, generationId: "attempt" });
  });

  it("moves only matching owned Notes, preserves content and Chats, and advances future timestamps", async () => {
    expect(
      await moveOwnedCategoryNotes(owner, {
        sourceCategoryId: source,
        targetCategoryId: target,
      }),
    ).toEqual({
      sourceCategoryId: source,
      targetCategoryId: target,
      movedCount: 1,
    });
    expect(
      await db.orm.public.Note.where({ id: noteId }).first(),
    ).toMatchObject({
      title: "Original title",
      markdown: "# Original",
      categoryId: target,
      updatedAt: new Date(version.getTime() + 1),
    });
    expect(
      await db.orm.public.Note.where({ userId: other }).all(),
    ).toMatchObject([
      { categoryId: source, markdown: "Secret", updatedAt: version },
    ]);
    expect(
      await db.orm.public.Chat.where({ userId: owner }).all(),
    ).toMatchObject([{ categoryId: source, title: "Keep this Chat" }]);
    expect(
      (
        await db.orm.public.Category.where({ userId: owner }).aggregate(
          (row) => ({ count: row.count() }),
        )
      ).count,
    ).toBe(2);
    await expect(
      updateOwnedNoteTitle(owner, {
        id: noteId,
        title: "Stale edit",
        updatedAt: version.toISOString(),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it("moves Uncategorized Notes and can move Notes back to Uncategorized", async () => {
    expect(
      (
        await moveOwnedCategoryNotes(owner, {
          sourceCategoryId: null,
          targetCategoryId: source,
        })
      ).movedCount,
    ).toBe(1);
    expect(
      (
        await moveOwnedCategoryNotes(owner, {
          sourceCategoryId: source,
          targetCategoryId: null,
        })
      ).movedCount,
    ).toBe(2);
    expect(
      await db.orm.public.Note.where({ id: uncategorized }).first(),
    ).toMatchObject({
      categoryId: null,
      updatedAt: new Date(version.getTime() + 2),
    });
  });

  it.each(["source", "target", "missing"])(
    "does not change Notes when a Category is foreign or missing: %s",
    async (kind) => {
      const before = await db.orm.public.Note.orderBy((row) =>
        row.id.asc(),
      ).all();

      await expect(
        moveOwnedCategoryNotes(owner, {
          sourceCategoryId: kind === "source" ? foreign : source,
          targetCategoryId:
            kind === "target"
              ? foreign
              : kind === "missing"
                ? randomUUID()
                : target,
        }),
      ).rejects.toMatchObject({ statusCode: 404 });
      expect(
        await db.orm.public.Note.orderBy((row) => row.id.asc()).all(),
      ).toEqual(before);
    },
  );

  it("returns zero without changing versions for an empty source", async () => {
    const empty = await db.orm.public.Category.create({
      userId: owner,
      name: "Empty",
      nameKey: "empty",
    });

    expect(
      (
        await moveOwnedCategoryNotes(owner, {
          sourceCategoryId: empty.id,
          targetCategoryId: target,
        })
      ).movedCount,
    ).toBe(0);
    expect(
      await db.orm.public.Note.where({ id: noteId }).first(),
    ).toMatchObject({
      updatedAt: version,
      categoryId: source,
    });
  });

  it("does not pull back a Note concurrently moved out of the source", async () => {
    const locked = Promise.withResolvers<undefined>();
    const release = Promise.withResolvers<undefined>();

    const concurrentMove = db.transaction(async (tx) => {
      await tx.orm.public.Note.where({ id: noteId }).updateFirst({
        categoryId: null,
      });
      locked.resolve(undefined);
      await release.promise;
    });

    await locked.promise;

    const bulkMove = moveOwnedCategoryNotes(owner, {
      sourceCategoryId: source,
      targetCategoryId: target,
    });

    try {
      await vi.waitFor(
        async () => {
          const [activity] = await db.query(
            db.raw.sql`
          SELECT EXISTS (
            SELECT 1 FROM pg_stat_activity
            WHERE application_name = ${applicationName}
              AND wait_event_type = 'Lock' AND query LIKE '%UPDATE "Note"%'
          ) AS waiting
        `
              .returnsRow({ waiting: "pg/bool@1" })
              .build(),
          );

          expect(activity?.waiting).toBe(true);
        },
        { timeout: 2000, interval: 25 },
      );
    } finally {
      release.resolve(undefined);
      await concurrentMove;
      await bulkMove;
    }

    expect((await bulkMove).movedCount).toBe(0);
    expect(
      await db.orm.public.Note.where({ id: noteId }).first(),
    ).toMatchObject({
      categoryId: null,
    });
  });
});
