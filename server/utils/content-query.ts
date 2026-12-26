import { createError } from "nuxt/server";
import { z } from "zod";
import { contentQuerySchema } from "./input-schemas";

const decimalQuery = z.string().regex(/^\d+$/).transform(Number);

const paginationQuery = z.object({
  limit: decimalQuery.pipe(z.int().min(1).max(50)).optional(),
  offset: decimalQuery.pipe(z.int().min(0).max(2_147_483_647)).optional(),
});

export function readContentPagination(query: Record<string, unknown>) {
  const parsed = paginationQuery.safeParse(query);

  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: "Invalid pagination" });
  }

  return { limit: parsed.data.limit ?? 20, offset: parsed.data.offset ?? 0 };
}

export function contentQuery(query: Record<string, unknown>) {
  const parsed = contentQuerySchema.safeParse(query);

  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: "Invalid filter or search",
    });
  }

  const { category, q } = parsed.data;
  // PostgreSQL LIKE metacharacters are literal search text, including backslashes.
  const text = typeof q === "string" ? q.replace(/[\\%_]/g, "\\$&") : "";

  return {
    categoryId:
      category === "uncategorized"
        ? null
        : category === "all"
          ? undefined
          : category,
    pattern: text ? `%${text}%` : undefined,
  };
}
