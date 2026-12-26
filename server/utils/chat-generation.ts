import { createError } from "nuxt/server";
import { getPrisma, type DatabaseTransaction } from "./prisma";
import { messageInputSchema } from "./input-schemas";
import { parseInput } from "./parse-input";
import type { ChatStatus } from "#shared/types/chat";

export const GENERATION_TIMEOUT = 120_000;

export const messageOrder = [
  <T>(row: { createdAt: { asc: () => T } }) => row.createdAt.asc(),
  <T>(row: { id: { asc: () => T } }) => row.id.asc(),
] as const;

export const messageSelection = [
  "id",
  "role",
  "content",
  "status",
  "replyToId",
  "createdAt",
] as const;

export function messageInput(body: unknown) {
  const input = parseInput(messageInputSchema, body);

  return { id: input.messageId, content: input.content };
}

export async function requireChat(userId: string, id: string) {
  const chat = await getPrisma().orm.public.Chat.where({ id, userId }).first();

  if (!chat) {
    throw createError({ statusCode: 404, statusMessage: "Chat not found" });
  }

  return chat;
}

// A database row lock serializes sends/generation across tabs and server processes.
export async function lockIdleChat(
  tx: DatabaseTransaction,
  userId: string,
  id: string,
) {
  const result = await tx.orm.public.Chat.where({
    id,
    userId,
    generationId: null,
  }).updateAndCount({ updatedAt: new Date() });

  if (!result) {
    throw createError({
      statusCode: 409,
      statusMessage: "A response is already being generated",
    });
  }
}

export async function recoverGeneration(userId: string, id: string) {
  await getPrisma().transaction(async (tx) => {
    const cutoff = new Date(Date.now() - GENERATION_TIMEOUT - 30_000);

    const expired = await tx.orm.public.Chat.where({ id, userId })
      .where((row) => row.generationId.isNotNull())
      .where((row) => row.generationStartedAt.lt(cutoff))
      .updateAndCount({ generationId: null, generationStartedAt: null });

    if (expired) {
      await tx.orm.public.Message.where({
        chatId: id,
        status: "generating",
      }).updateAndCount({ status: "failed" });
    }
  });
}

// Only the attempt that still owns the chat may write or release its lock.
export async function saveGeneration(
  userId: string,
  chatId: string,
  attemptId: string,
  messageId: string,
  content: string,
  status: ChatStatus,
) {
  return getPrisma().transaction(async (tx) => {
    const updated = await tx.orm.public.Chat.where({
      id: chatId,
      userId,
      generationId: attemptId,
    }).updateAndCount(
      status === "generating"
        ? { updatedAt: new Date() }
        : { generationId: null, generationStartedAt: null },
    );

    if (!updated) return false;
    await tx.orm.public.Message.where({ id: messageId, chatId }).updateAndCount(
      { content, status },
    );

    return true;
  });
}
