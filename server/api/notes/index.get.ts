import { getAuthenticatedUserId } from "~~/server/utils/auth";
import { readContentPagination } from "~~/server/utils/content-query";
import { searchOwnedNotes } from "~~/server/utils/note-reads";

export default defineEventHandler(async (event) => {
  const userId = await getAuthenticatedUserId(event);

  const query = getQuery(event);

  const { notes, nextOffset } = await searchOwnedNotes(userId, {
    ...query,
    ...readContentPagination(query),
  });

  return { items: notes, nextOffset };
});
