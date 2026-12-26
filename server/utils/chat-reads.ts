import { createError } from "nuxt/server";
import { or } from "@prisma/orm-postgres/orm-client";
import { getPrisma } from "./prisma";
import { contentQuery } from "./content-query";
import { contentPreview } from "#shared/utils/content-preview";
import { chatStatusSchema } from "#shared/schemas/chat";
import {
  recoverGeneration,
  messageSelection,
  messageOrder,
} from "./chat-generation";

export async function searchOwnedChats(
  userId: string,
  query: { q?: string; category?: string; limit: number; offset: number },
) {
  const { limit, offset } = query;

  const { categoryId, pattern } = contentQuery(query);

  const owned = getPrisma().orm.public.Chat.where({
    userId,
    ...(categoryId === undefined ? {} : { categoryId }),
  });

  const matches = pattern
    ? owned.where((row) =>
        or(
          row.title.ilike(pattern),
          row.messages.some((message) => message.content.ilike(pattern)),
        ),
      )
    : owned;

  const chats = await matches
    .select("id", "title", "categoryId", "updatedAt")
    .include("messages", (relation) =>
      relation
        .where({ role: "user" })
        .select("content")
        .orderBy(messageOrder)
        .limit(1),
    )
    .orderBy([(row) => row.updatedAt.desc(), (row) => row.id.asc()])
    .limit(limit + 1)
    .offset(offset)
    .all();

  return {
    chats: await Promise.all(
      chats.slice(0, limit).map(async ({ messages, ...chat }) => ({
        ...chat,
        preview: await contentPreview(messages[0]?.content ?? ""),
      })),
    ),
    nextOffset: chats.length > limit ? offset + limit : null,
  };
}

function parseMessageStatus<T extends { status: string }>(message: T) {
  return { ...message, status: chatStatusSchema.parse(message.status) };
}

// Tool reads must not recover or otherwise mutate generation state.
export async function readOwnedChatPage(
  userId: string,
  input: { id: string; limit: number; offset: number },
) {
  const { id, limit, offset } = input;

  const chat = await getPrisma()
    .orm.public.Chat.where({ id, userId })
    .select("id", "title", "categoryId", "updatedAt")
    .include("messages", (relation) =>
      relation
        .select(...messageSelection)
        .orderBy(messageOrder)
        .limit(limit + 1)
        .offset(offset),
    )
    .first();

  if (!chat) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  return {
    ...chat,
    messages: chat.messages.slice(0, limit).map(parseMessageStatus),
    nextOffset: chat.messages.length > limit ? offset + limit : null,
  };
}

export async function readOwnedChat(userId: string, id: string | undefined) {
  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  await recoverGeneration(userId, id);

  const chat = await getPrisma()
    .orm.public.Chat.where({ id, userId })
    .select("id", "title", "categoryId", "updatedAt", "generationId")
    .include("messages", (relation) =>
      relation.select(...messageSelection).orderBy(messageOrder),
    )
    .first();

  if (!chat) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  return {
    ...chat,
    messages: chat.messages.map(parseMessageStatus),
  };
}
