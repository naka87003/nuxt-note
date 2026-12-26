import { normalizeNoteContent, normalizeNoteTitle } from "./notes";
import { ownedCategory, lockOwnedCategories } from "./categories";
import { getPrisma, type DatabaseTransaction } from "./prisma";
import { createError } from "nuxt/server";
import { param } from "@prisma/orm-family-sql/relational-core/expression";
import {
  createNoteInputSchema,
  updateNoteInputSchema,
  updateNoteCategoryInputSchema,
  updateNoteTitleInputSchema,
  deleteNoteInputSchema,
  moveCategoryInputSchema,
} from "./input-schemas";
import { parseInput } from "./parse-input";

const savedNoteMetadataSelect = [
  "id",
  "title",
  "categoryId",
  "createdAt",
  "updatedAt",
] as const;

const savedNoteSelect = [...savedNoteMetadataSelect, "markdown"] as const;

export async function moveOwnedCategoryNotes(userId: string, body: unknown) {
  const input = parseInput(moveCategoryInputSchema, body);

  return getPrisma().transaction(async (tx) => {
    await lockOwnedCategories(tx, userId, [
      input.sourceCategoryId,
      input.targetCategoryId,
    ]);

    const movedCount = await moveCategoryNotes(
      tx,
      userId,
      input.sourceCategoryId,
      input.targetCategoryId,
    );

    return { ...input, movedCount };
  });
}

// Shared by standalone moves and Category merges within their transaction.
export async function moveCategoryNotes(
  tx: DatabaseTransaction,
  userId: string,
  sourceCategoryId: string | null,
  targetCategoryId: string | null,
) {
  // One atomic update; advance every version even within the same millisecond.
  const { affectedRows } = await tx.execute(
    tx.raw.sql`
    UPDATE "Note"
    SET "categoryId" = ${param(targetCategoryId, { codecId: "pg/text@1" })}::text,
        "updatedAt" = GREATEST(
          clock_timestamp() AT TIME ZONE 'UTC',
          "updatedAt" + INTERVAL '1 millisecond'
        )
    WHERE "userId" = ${userId}
      AND "categoryId" IS NOT DISTINCT FROM ${param(sourceCategoryId, { codecId: "pg/text@1" })}::text
  `
      .affectedCount()
      .build(),
  );

  return affectedRows;
}

async function throwNoteWriteError(userId: string, id: string): Promise<never> {
  const note = await getPrisma()
    .orm.public.Note.where({ id, userId })
    .select("id")
    .first();

  if (!note) {
    throw createError({ statusCode: 404, statusMessage: "Note not found" });
  }

  throw createError({ statusCode: 409, statusMessage: "Note has changed" });
}

export async function deleteOwnedNote(userId: string, body: unknown) {
  const input = parseInput(deleteNoteInputSchema, body);
  const db = getPrisma();

  const deleted = await db.orm.public.Note.where({
    id: input.id,
    userId,
    updatedAt: new Date(input.updatedAt),
  }).deleteAndCount();

  if (deleted) return { id: input.id, deleted: true };

  return throwNoteWriteError(userId, input.id);
}

export async function updateOwnedNote(userId: string, body: unknown) {
  const input = parseInput(updateNoteInputSchema, body);
  const content = normalizeNoteContent(input);

  const categoryId =
    input.categoryId === undefined
      ? undefined
      : await ownedCategory(userId, input.categoryId);

  const note = await updateNoteVersion(
    userId,
    input,
    {
      ...content,
      ...(categoryId === undefined ? {} : { categoryId }),
    },
    savedNoteSelect,
  );

  return { ...note, title: String(note.title) };
}

export async function updateOwnedNoteCategory(userId: string, body: unknown) {
  const input = parseInput(updateNoteCategoryInputSchema, body);
  const categoryId = await ownedCategory(userId, input.categoryId);

  return updateNoteVersion(
    userId,
    input,
    { categoryId },
    savedNoteMetadataSelect,
  );
}

export async function updateOwnedNoteTitle(userId: string, body: unknown) {
  const input = parseInput(updateNoteTitleInputSchema, body);

  return updateNoteVersion(
    userId,
    input,
    {
      title: normalizeNoteTitle(input.title),
    },
    savedNoteMetadataSelect,
  );
}

async function updateNoteVersion<
  S extends typeof savedNoteMetadataSelect | typeof savedNoteSelect,
>(
  userId: string,
  input: { id: string; updatedAt: string },
  data: { title?: string; markdown?: string; categoryId?: string | null },
  select: S,
) {
  const db = getPrisma();
  const expectedUpdatedAt = new Date(input.updatedAt);

  const note = await db.orm.public.Note.where({
    id: input.id,
    userId,
    updatedAt: expectedUpdatedAt,
  })
    .select(...select)
    .updateFirst({
      ...data,
      // Advance even if two requests arrive within the same millisecond.
      updatedAt: new Date(
        Math.max(Date.now(), expectedUpdatedAt.getTime() + 1),
      ),
    });

  if (!note) return throwNoteWriteError(userId, input.id);

  return note;
}

export async function createOwnedNote(userId: string, body: unknown) {
  const input = parseInput(createNoteInputSchema, body);
  const content = normalizeNoteContent(input);
  const categoryId = await ownedCategory(userId, input.categoryId);

  const note = await getPrisma()
    .orm.public.Note.select(...savedNoteSelect)
    .create({ ...content, userId, categoryId });

  return { ...note, title: String(note.title) };
}
