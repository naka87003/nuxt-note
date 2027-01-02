import { createError } from "nuxt/server";
import { param } from "@prisma/orm-family-sql/relational-core/expression";
import { getPrisma, type DatabaseTransaction } from "./prisma";
import { ownedCategory, lockOwnedCategories } from "./categories";
import {
  updateChatSchema,
  updateChatTitleInputSchema,
  deleteChatBodySchema,
  moveCategoryInputSchema,
} from "./input-schemas";
import { parseInput } from "./parse-input";

export async function moveOwnedCategoryChats(
  userId: string,
  body: unknown,
  currentChatId?: string,
) {
  const input = parseInput(moveCategoryInputSchema, body);

  return getPrisma().transaction(async (tx) => {
    await lockOwnedCategories(tx, userId, [
      input.sourceCategoryId,
      input.targetCategoryId,
    ]);

    const moved = await moveCategoryChats(
      tx,
      userId,
      input.sourceCategoryId,
      input.targetCategoryId,
      currentChatId,
    );

    return { ...input, ...moved };
  });
}

// Shared by standalone moves and Category merges within their transaction.
export async function moveCategoryChats(
  tx: DatabaseTransaction,
  userId: string,
  sourceCategoryId: string | null,
  targetCategoryId: string | null,
  currentChatId?: string,
) {
  // Aggregate on the server rather than returning every moved Chat ID.
  const [moved] = await tx.query(
    tx.raw.sql`
    WITH moved AS (
      UPDATE "Chat"
      SET "categoryId" = ${param(targetCategoryId, { codecId: "pg/text@1" })}::text,
          "updatedAt" = GREATEST(
            clock_timestamp() AT TIME ZONE 'UTC',
            "updatedAt" + INTERVAL '1 millisecond'
          )
      WHERE "userId" = ${userId}
        AND "categoryId" IS NOT DISTINCT FROM ${param(sourceCategoryId, { codecId: "pg/text@1" })}::text
      RETURNING "id"
    )
    SELECT COUNT(*)::integer AS "movedCount",
           COALESCE(bool_or("id" = ${param(currentChatId ?? null, { codecId: "pg/text@1" })}::text), false) AS "currentChatMoved"
    FROM moved
  `
      .returnsRow({
        movedCount: "pg/int4@1",
        currentChatMoved: "pg/bool@1",
      })
      .build(),
  );

  if (!moved) {
    throw createError({
      statusCode: 500,
      statusMessage: "Could not move Chats",
    });
  }

  return moved;
}

async function throwChatWriteError(userId: string, id: string): Promise<never> {
  const chat = await getPrisma()
    .orm.public.Chat.where({ id, userId })
    .select("id")
    .first();

  if (!chat) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  throw createError({ statusCode: 409, statusMessage: "Chat has changed" });
}

export async function updateOwnedChat(
  userId: string,
  id: string | undefined,
  body: unknown,
) {
  const db = getPrisma();

  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  const chat = await db.orm.public.Chat.where({ id, userId })
    .select("id")
    .first();

  if (!chat) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  const input = parseInput(updateChatSchema, body);

  const categoryId =
    input.categoryId === undefined
      ? undefined
      : await ownedCategory(userId, input.categoryId);

  return updateChatVersion(
    userId,
    { id, updatedAt: input.updatedAt },
    {
      ...(categoryId !== undefined ? { categoryId } : {}),
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
    },
  );
}

export async function updateOwnedChatTitle(userId: string, body: unknown) {
  const input = parseInput(updateChatTitleInputSchema, body);

  return updateChatVersion(userId, input, { title: input.title.trim() });
}

async function updateChatVersion(
  userId: string,
  input: { id: string; updatedAt?: string },
  data: { title?: string; categoryId?: string | null },
) {
  const { id } = input;

  const expectedUpdatedAt =
    input.updatedAt === undefined ? undefined : new Date(input.updatedAt);

  // Without a version, preserve the existing browser API's automatic timestamp.
  // With a version, advance even within the same millisecond.
  const updatedAt = expectedUpdatedAt
    ? new Date(Math.max(Date.now(), expectedUpdatedAt.getTime() + 1))
    : undefined;

  const chat = await getPrisma()
    .orm.public.Chat.where({
      id,
      userId,
      ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
    })
    .select("id", "title", "categoryId", "updatedAt")
    .updateFirst({
      ...data,
      ...(updatedAt ? { updatedAt } : {}),
    });

  return chat ?? throwChatWriteError(userId, id);
}

export async function deleteOwnedChat(
  userId: string,
  id: string | undefined,
  body: unknown = {},
) {
  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  const input = parseInput(deleteChatBodySchema, body);

  const result = await getPrisma()
    .orm.public.Chat.where({
      id,
      userId,
      ...(input.updatedAt === undefined
        ? {}
        : { updatedAt: new Date(input.updatedAt) }),
    })
    .deleteAndCount();

  if (result) return { id, deleted: true };

  if (input.updatedAt !== undefined) {
    return throwChatWriteError(userId, id);
  }

  throw createError({ statusCode: 404, statusMessage: "Chat not found" });
}
