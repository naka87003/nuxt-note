import { createError } from "nuxt/server";
import { getPrisma } from "./prisma";
import { contentQuery } from "./content-query";
import { contentPreview } from "#shared/utils/content-preview";

export async function searchOwnedNotes(
  userId: string,
  query: { q?: string; category?: string; limit: number; offset: number },
) {
  // Both the Notes API and the MCP tool validate pagination before calling this function.
  const { limit, offset } = query;

  const notes = await getPrisma().note.findMany({
    where: { userId, ...contentQuery(query, "markdown") },
    select: {
      id: true,
      title: true,
      categoryId: true,
      updatedAt: true,
      markdown: true,
    },
    orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
  });

  return {
    notes: await Promise.all(
      notes.slice(0, limit).map(async ({ markdown, ...note }) => ({
        ...note,
        preview: await contentPreview(markdown),
      })),
    ),
    nextOffset: notes.length > limit ? offset + limit : null,
  };
}

export async function readOwnedNote(userId: string, id: string | undefined) {
  if (!id) {
    throw createError({ statusCode: 404, statusMessage: "Note not found" });
  }

  const note = await getPrisma().note.findFirst({
    where: { id, userId },
    select: {
      id: true,
      title: true,
      markdown: true,
      categoryId: true,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!note) {
    throw createError({ statusCode: 404, statusMessage: "Note not found" });
  }

  return note;
}
