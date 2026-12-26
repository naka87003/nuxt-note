import { INPUT_LIMITS } from "#shared/utils/input-limits";
import { createError } from "nuxt/server";
import {
  getPrisma,
  isUniqueViolation,
  type DatabaseTransaction,
} from "./prisma";
import { categoryIdSchema, categoryNameSchema } from "./input-schemas";

export async function lockOwnedCategories(
  tx: DatabaseTransaction,
  userId: string,
  ids: (string | null)[],
  lock: "share" | "update" = "share",
) {
  const categoryIds = ids.filter((id) => id !== null);

  // Consistent lock order keeps both Categories owned and present until commit.
  const owned = tx.orm.public.Category.where({ userId })
    .where((row) => row.id.in(categoryIds))
    .select("id")
    .orderBy((row) => row.id.asc());

  const categories = await (
    lock === "update" ? owned.forUpdate() : owned.forShare()
  ).all();

  if (categories.length !== categoryIds.length) {
    throw createError({ statusCode: 404, statusMessage: "Category not found" });
  }
}

export function categoryName(body: unknown) {
  const parsed = categoryNameSchema.safeParse(body);

  if (!parsed.success) {
    const issue = parsed.error.issues[0];

    if (issue?.code === "invalid_type") {
      throw createError({
        statusCode: 400,
        statusMessage: issue.path.length
          ? "Invalid category name"
          : "Invalid category",
      });
    }

    throw createError({
      statusCode: 400,
      statusMessage: `Use 1–${INPUT_LIMITS.categoryName} characters for the category name`,
    });
  }

  return parsed.data;
}

export async function ownedCategory(userId: string, value: unknown) {
  const parsed = categoryIdSchema.safeParse(value);

  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Invalid category" });
  }

  if (parsed.data == null) return null;

  const category = await getPrisma()
    .orm.public.Category.where({ id: parsed.data, userId })
    .select("id")
    .first();

  if (!category) {
    throw createError({ statusCode: 404, statusMessage: "Category not found" });
  }

  return category.id;
}

export function categoryConflict(error: unknown): never {
  if (isUniqueViolation(error)) {
    throw createError({
      statusCode: 409,
      statusMessage: "A category with this name already exists",
    });
  }

  throw error;
}

export async function createOwnedCategory(userId: string, input: unknown) {
  const data = categoryName(input);

  try {
    const category = await getPrisma()
      .orm.public.Category.select("id", "name")
      .create({ ...data, userId });

    return { id: category.id, name: String(category.name) };
  } catch (error) {
    categoryConflict(error);
  }
}

export async function updateOwnedCategory(
  userId: string,
  id: string,
  input: unknown,
) {
  const data = categoryName(input);

  try {
    const result = await getPrisma()
      .orm.public.Category.where({ id, userId })
      .updateAndCount(data);

    if (!result) {
      throw createError({
        statusCode: 404,
        statusMessage: "Category not found",
      });
    }

    return { id, name: data.name };
  } catch (error) {
    categoryConflict(error);
  }
}

export async function deleteOwnedCategory(userId: string, id: string) {
  // Foreign keys set both Notes and Chats to Uncategorized without deleting content.
  const result = await getPrisma()
    .orm.public.Category.where({ id, userId })
    .deleteAndCount();

  if (!result) {
    throw createError({ statusCode: 404, statusMessage: "Category not found" });
  }

  return { id, deleted: true };
}
