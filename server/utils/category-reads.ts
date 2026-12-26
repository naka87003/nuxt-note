import { createError } from "nuxt/server";
import { getPrisma } from "./prisma";

function ownedCategoriesWithCounts(userId: string) {
  return getPrisma()
    .orm.public.Category.where({ userId })
    .select("id", "name")
    .include("notes", (notes) => notes.where({ userId }).count())
    .include("chats", (chats) => chats.where({ userId }).count());
}

export async function readOwnedCategory(userId: string, id: string) {
  const category = await ownedCategoriesWithCounts(userId)
    .where({ id })
    .first();

  if (!category) {
    throw createError({ statusCode: 404, statusMessage: "Category not found" });
  }

  return {
    id: category.id,
    name: String(category.name),
    noteCount: category.notes,
    chatCount: category.chats,
  };
}

export async function listOwnedCategories(userId: string) {
  const categories = await getPrisma()
    .orm.public.Category.where({ userId })
    .select("id", "name")
    .orderBy([(row) => row.nameKey.asc(), (row) => row.id.asc()])
    .all();

  return {
    categories: categories.map(({ id, name }) => ({ id, name: String(name) })),
  };
}

export async function listOwnedCategoriesWithCounts(userId: string) {
  const { Note, Chat } = getPrisma().orm.public;

  const [categories, notes, chats, uncategorizedNotes, uncategorizedChats] =
    await Promise.all([
      ownedCategoriesWithCounts(userId)
        .orderBy([(row) => row.nameKey.asc(), (row) => row.id.asc()])
        .all(),
      Note.where({ userId }).aggregate((row) => ({ count: row.count() })),
      Chat.where({ userId }).aggregate((row) => ({ count: row.count() })),
      Note.where({ userId, categoryId: null }).aggregate((row) => ({
        count: row.count(),
      })),
      Chat.where({ userId, categoryId: null }).aggregate((row) => ({
        count: row.count(),
      })),
    ]);

  return {
    items: categories.map(({ id, name, notes, chats }) => ({
      id,
      name: String(name),
      _count: { notes, chats },
    })),
    totals: { notes: notes.count, chats: chats.count },
    uncategorized: {
      notes: uncategorizedNotes.count,
      chats: uncategorizedChats.count,
    },
  };
}
