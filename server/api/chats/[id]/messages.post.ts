import { createError } from "nuxt/server";
import { getAuthenticatedUserId } from "~~/server/utils/auth";
import { getPrisma } from "~~/server/utils/prisma";
import {
  lockIdleChat,
  messageInput,
  recoverGeneration,
  requireChat,
} from "~~/server/utils/chat-generation";

export default defineEventHandler(async (event) => {
  const userId = await getAuthenticatedUserId(event);
  const id = getRouterParam(event, "id");

  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  await requireChat(userId, id);
  const message = messageInput(await readBody(event));
  await recoverGeneration(userId, id);

  return getPrisma().transaction(async (tx) => {
    await lockIdleChat(tx, userId, id);

    const existing = await tx.orm.public.Message.where({
      id: message.id,
      chatId: id,
      role: "user",
    }).first();

    if (existing) {
      if (existing.content !== message.content) {
        throw createError({
          statusCode: 409,
          statusMessage: "Request already used",
        });
      }

      return { messageId: existing.id };
    }

    const last = await tx.orm.public.Message.where({ chatId: id })
      .orderBy([(row) => row.createdAt.desc(), (row) => row.id.desc()])
      .first();

    if (last?.role === "user") {
      throw createError({
        statusCode: 409,
        statusMessage: "Retry the unanswered message first",
      });
    }

    await tx.orm.public.Message.create({
      ...message,
      role: "user",
      chatId: id,
      createdAt: new Date(
        Math.max(Date.now(), (last?.createdAt.getTime() ?? 0) + 1),
      ),
    });

    return { messageId: message.id };
  });
});
