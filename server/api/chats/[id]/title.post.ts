import { createError } from "nuxt/server";
import { getAuthenticatedUserId } from "~~/server/utils/auth";
import { messageOrder, requireChat } from "~~/server/utils/chat-generation";
import { summarizeChatTitle } from "~~/server/utils/chat-title";
import { getPrisma } from "~~/server/utils/prisma";

export default defineEventHandler(async (event) => {
  const userId = await getAuthenticatedUserId(event);
  const id = getRouterParam(event, "id");

  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  const chat = await requireChat(userId, id);

  if (chat.title !== null) {
    return { title: chat.title };
  }

  const prisma = getPrisma();

  const question = await prisma.orm.public.Message.where({
    chatId: id,
    role: "user",
  })
    .orderBy(messageOrder)
    .first();

  if (!question) {
    return { title: chat.title };
  }

  const reply = await prisma.orm.public.Message.where({
    chatId: id,
    replyToId: question.id,
    status: "completed",
  }).first();

  const config = useRuntimeConfig(event);

  if (!reply || !config.openaiApiKey || !config.openaiModel) {
    return { title: chat.title };
  }

  // Title failures must never affect the completed answer or its existing title.
  try {
    const title = await summarizeChatTitle(
      question.content,
      reply.content,
      config,
    );

    if (!title) {
      return { title: chat.title };
    }

    const updated = await prisma.orm.public.Chat.where({
      id,
      userId,
      title: null,
    }).updateAndCount({ title });

    return { title: updated ? title : null };
  } catch {
    return { title: chat.title };
  }
});
