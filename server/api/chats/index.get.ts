import { getAuthenticatedUserId } from "~~/server/utils/auth";
import { searchOwnedChats } from "~~/server/utils/chat-reads";
import { readContentPagination } from "~~/server/utils/content-query";

export default defineEventHandler(async (event) => {
  const userId = await getAuthenticatedUserId(event);

  const query = getQuery(event);

  const { chats, nextOffset } = await searchOwnedChats(userId, {
    ...query,
    ...readContentPagination(query),
  });

  return { items: chats, nextOffset };
});
