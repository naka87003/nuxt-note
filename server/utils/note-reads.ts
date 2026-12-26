import { createError } from "nuxt/server";
import { getPrisma } from "./prisma";
import { contentQuery } from "./content-query";
import { contentPreview } from "#shared/utils/content-preview";
import { or } from "@prisma/orm-postgres/orm-client";

export async function searchOwnedNotes(
  userId: string,
  query: { q?: string; category?: string; limit: number; offset: number },
) {
  // Both the Notes API and the MCP tool validate pagination before calling this function.
  const { limit, offset } = query;

  const { categoryId, pattern } = contentQuery(query);

  const owned = getPrisma().orm.public.Note.where({
    userId,
    ...(categoryId === undefined ? {} : { categoryId }),
  });

  const matches = pattern
    ? owned.where((row) =>
        or(row.title.ilike(pattern), row.markdown.ilike(pattern)),
      )
    : owned;

  const notes = await matches
    .select("id", "title", "categoryId", "updatedAt", "markdown")
    .orderBy([(row) => row.updatedAt.desc(), (row) => row.id.asc()])
    .limit(limit + 1)
    .offset(offset)
    .all();

  return {
    notes: await Promise.all(
      notes.slice(0, limit).map(async ({ markdown, ...note }) => ({
        ...note,
        title: String(note.title),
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

  const note = await getPrisma()
    .orm.public.Note.where({ id, userId })
    .select("id", "title", "markdown", "categoryId", "createdAt", "updatedAt")
    .first();

  if (!note) {
    throw createError({ statusCode: 404, statusMessage: "Note not found" });
  }

  return { ...note, title: String(note.title) };
}
