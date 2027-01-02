import { getAuthenticatedUserId } from "~~/server/utils/auth";
import { updateOwnedChat } from "~~/server/utils/chat-writes";

export default defineEventHandler(async (event) => {
  const userId = await getAuthenticatedUserId(event);

  return updateOwnedChat(
    userId,
    getRouterParam(event, "id"),
    await readBody(event),
  );
});
